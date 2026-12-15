import { Server, Socket } from 'socket.io';

interface TelemedicineSession {
  roomName: string;
  doctorSocketId?: string;
  patientSocketId?: string;
  doctorIdentity?: string;
  patientIdentity?: string;
  createdAt: Date;
  isActive: boolean;
}

interface PoseData {
  landmarks: any[];
  metrics: {
    posture: any;
    joints: any;
    symmetry: any;
  };
  timestamp: number;
}

// Lo que el médico y el paciente se mandan para la pupilometría. `-estado`: 'recibida', 'en-curso',
// 'camara-negada', 'cancelada', 'camara-no-volvio'; `-resultado`: lo que devuelve examenPupilas (solo texto y cifras).
const EVENTOS_PUPILOMETRIA = ['pupilometria-iniciar', 'pupilometria-cancelar', 'pupilometria-estado', 'pupilometria-resultado'];
const MAX_BYTES_PUPILOMETRIA = 50_000;
// Lo que puede tardar el paciente en tocar Empezar, permitir la cámara y hacer la prueba
const VIGENCIA_SOLICITUD_MS = 15 * 60 * 1000;

function esAvisoSuelto(data: unknown): boolean {
  const estado = data && typeof data === 'object' ? (data as { estado?: unknown }).estado : null;
  return estado === 'camara-no-volvio' || estado === 'cancelada';
}

function salaPupilometria(data: unknown): string | null {
  const roomName = data && typeof data === 'object' ? (data as { roomName?: unknown }).roomName : null;
  if (typeof roomName !== 'string' || !roomName || roomName.length > 200) return null;
  return `pupil:${roomName}`;
}

class TelemedicineSocketService {
  private io: Server | null = null;
  private sessions: Map<string, TelemedicineSession> = new Map();
  // Pupilometrías pedidas y aún sin resultado, por cuarto (ver pupilometriaReenviar)
  private pupilometriasPendientes: Map<string, { solicitante: string; hasta: number }> = new Map();

  initialize(io: Server) {
    this.io = io;
    console.log('[Telemedicine] Socket.io service initialized');

    // Namespace específico para telemedicina
    const telemedicineNamespace = io.of('/telemedicine');

    telemedicineNamespace.on('connection', (socket: Socket) => {
      console.log(`[Telemedicine] Client connected: ${socket.id}`);

      // Médico crea sesión de análisis
      socket.on('create-analysis-session', (data: { roomName: string; doctorIdentity: string }) => {
        this.handleCreateSession(socket, data);
      });

      // Paciente se une a sesión existente
      socket.on('join-analysis-session', (data: { roomName: string; patientIdentity: string }) => {
        this.handleJoinSession(socket, data);
      });

      // Paciente envía datos de pose
      socket.on('pose-data', (data: { roomName: string; poseData: PoseData }) => {
        this.handlePoseData(socket, data);
      });

      // Finalizar sesión
      socket.on('end-analysis-session', (data: { roomName: string }) => {
        this.handleEndSession(socket, data);
      });

      // Pupilometría (Daniel, 15-dic-2026): el médico la pide, el celular del paciente la corre y
      // le devuelve el resultado. El servidor solo reenvía dentro del cuarto `pupil:<sala>`; lo
      // guarda el navegador del médico (POST /api/video/pupilometria/:historiaId).
      socket.on('pupilometria-unirse', (data: unknown) => this.pupilometriaUnirse(socket, data));
      for (const evento of EVENTOS_PUPILOMETRIA) {
        socket.on(evento, (data: unknown) => this.pupilometriaReenviar(socket, evento, data));
      }

      // Desconexión
      socket.on('disconnect', () => {
        this.handleDisconnect(socket);
      });
    });
  }

  private pupilometriaUnirse(socket: Socket, data: unknown) {
    const sala = salaPupilometria(data);
    if (!sala) return;
    socket.join(sala);
  }

  /**
   * Reenvía a los demás del cuarto. Quien manda entra al cuarto si no estaba: al reconectar,
   * socket.io manda lo que tenía en cola ANTES del 'connect' que vuelve a unirlo, y sin esto el
   * resultado de un celular que se cortó a mitad de la prueba se perdía.
   * Estado y resultado solo pasan mientras hay una solicitud del médico vigente, y nunca de vuelta
   * al socket que la pidió: así nadie le mete un resultado al médico sin que él lo haya pedido.
   */
  private pupilometriaReenviar(socket: Socket, evento: string, data: unknown) {
    const sala = salaPupilometria(data);
    if (!sala) return;
    let carga: string;
    try {
      carga = JSON.stringify(data);
    } catch {
      return;
    }
    if (carga.length > MAX_BYTES_PUPILOMETRIA) return;
    if (!socket.rooms.has(sala)) socket.join(sala);

    const ahora = Date.now();
    const pendiente = this.pupilometriasPendientes.get(sala);
    if (evento === 'pupilometria-iniciar') {
      this.pupilometriasPendientes.set(sala, { solicitante: socket.id, hasta: ahora + VIGENCIA_SOLICITUD_MS });
    } else if (evento === 'pupilometria-cancelar') {
      // Cualquiera del cuarto: solo cierra una pantalla que espera un toque, y el médico pudo
      // haber reconectado con otro socket.id
      this.pupilometriasPendientes.delete(sala);
    } else if (evento === 'pupilometria-estado' && esAvisoSuelto(data)) {
      // "La cámara no volvió" y "cancelada" pasan siempre: pueden llegar después de un cancelar
    } else {
      if (!pendiente || pendiente.hasta < ahora || pendiente.solicitante === socket.id) return;
      if (evento === 'pupilometria-resultado') this.pupilometriasPendientes.delete(sala);
    }
    socket.to(sala).emit(evento, data);
  }

  private handleCreateSession(socket: Socket, data: { roomName: string; doctorIdentity: string }) {
    const { roomName, doctorIdentity } = data;

    console.log(`[Telemedicine] Doctor creating session: ${roomName} by ${doctorIdentity}`);

    // Verificar si ya existe una sesión
    if (this.sessions.has(roomName)) {
      const existingSession = this.sessions.get(roomName)!;

      // Si la sesión existe pero está inactiva (paciente esperando), activarla con el doctor
      if (!existingSession.isActive) {
        existingSession.doctorSocketId = socket.id;
        existingSession.doctorIdentity = doctorIdentity;
        existingSession.isActive = true;
        socket.join(roomName);

        const patientConnected = !!existingSession.patientSocketId;

        socket.emit('session-created', {
          roomName,
          sessionCode: roomName,
          patientConnected,
        });

        // Si hay un paciente esperando, notificarle que el doctor se conectó y activó la sesión
        if (patientConnected) {
          console.log(`[Telemedicine] Notifying waiting patient that doctor activated session`);
          // Notificar al doctor que el paciente ya estaba esperando
          socket.emit('patient-connected', {
            patientIdentity: existingSession.patientIdentity,
          });
          // Notificar al paciente que la sesión fue activada por el doctor
          socket.to(roomName).emit('session-activated-by-doctor', {
            doctorIdentity,
          });
        }

        console.log(`[Telemedicine] Session activated: ${roomName}, patient connected: ${patientConnected}`);
        return;
      }

      // Si está activa, informar error
      socket.emit('session-error', { message: 'Session already active' });
      return;
    }

    // Crear nueva sesión
    const session: TelemedicineSession = {
      roomName,
      doctorSocketId: socket.id,
      doctorIdentity,
      createdAt: new Date(),
      isActive: true,
    };

    this.sessions.set(roomName, session);
    socket.join(roomName);

    socket.emit('session-created', {
      roomName,
      sessionCode: roomName,
      patientConnected: false,
    });

    console.log(`[Telemedicine] New session created: ${roomName}`);
  }

  private handleJoinSession(socket: Socket, data: { roomName: string; patientIdentity: string }) {
    const { roomName, patientIdentity } = data;

    console.log(`[Telemedicine] Patient attempting to join: ${roomName} as ${patientIdentity}`);

    const session = this.sessions.get(roomName);

    // Si no existe sesión, crear una sesión pendiente esperando al doctor
    if (!session) {
      console.log(`[Telemedicine] No session found, patient ${patientIdentity} will wait for doctor`);

      // Crear sesión pendiente (sin doctor aún)
      const pendingSession: TelemedicineSession = {
        roomName,
        patientSocketId: socket.id,
        patientIdentity,
        createdAt: new Date(),
        isActive: false, // Inactiva hasta que el doctor la active
      };

      this.sessions.set(roomName, pendingSession);
      socket.join(roomName);

      // Notificar al paciente que está esperando
      socket.emit('session-joined', {
        roomName,
        doctorIdentity: null, // Aún no hay doctor
      });

      console.log(`[Telemedicine] Patient ${patientIdentity} waiting in session ${roomName}`);
      return;
    }

    // Si la sesión existe pero no está activa, actualizar con el paciente
    if (!session.isActive) {
      session.patientSocketId = socket.id;
      session.patientIdentity = patientIdentity;
      socket.join(roomName);

      socket.emit('session-joined', {
        roomName,
        doctorIdentity: session.doctorIdentity,
      });

      console.log(`[Telemedicine] Patient ${patientIdentity} joined inactive session ${roomName}`);
      return;
    }

    // Si la sesión está activa, unir al paciente inmediatamente
    session.patientSocketId = socket.id;
    session.patientIdentity = patientIdentity;

    socket.join(roomName);

    // Notificar al paciente que se unió exitosamente
    socket.emit('session-joined', {
      roomName,
      doctorIdentity: session.doctorIdentity,
    });

    // Notificar al médico que el paciente se conectó
    socket.to(roomName).emit('patient-connected', {
      patientIdentity,
    });

    console.log(`[Telemedicine] Patient ${patientIdentity} joined active session ${roomName}`);
  }

  private handlePoseData(socket: Socket, data: { roomName: string; poseData: PoseData }) {
    const { roomName, poseData } = data;

    const session = this.sessions.get(roomName);

    if (!session || !session.isActive) {
      return;
    }

    // Reenviar datos solo al médico (doctor socket).
    // volatile: si la conexión del médico está ocupada, el cuadro se descarta en vez de encolarse.
    // Son datos en vivo; un cuadro viejo no sirve y la cola hacía que el cierre tardara minutos.
    socket.to(roomName).volatile.emit('pose-data-update', poseData);
  }

  private handleEndSession(_socket: Socket, data: { roomName: string }) {
    const { roomName } = data;

    console.log(`[Telemedicine] Ending session: ${roomName}`);

    const session = this.sessions.get(roomName);

    if (!session) {
      return;
    }

    // Marcar sesión como inactiva (no eliminar inmediatamente por si quieren reanudar)
    session.isActive = false;

    // Notificar a todos los participantes
    this.io?.of('/telemedicine').to(roomName).emit('session-ended', { roomName });

    console.log(`[Telemedicine] Session ${roomName} ended`);
  }

  private handleDisconnect(socket: Socket) {
    console.log(`[Telemedicine] Client disconnected: ${socket.id}`);

    // Buscar si este socket pertenece a alguna sesión activa
    for (const [roomName, session] of this.sessions.entries()) {
      if (session.doctorSocketId === socket.id || session.patientSocketId === socket.id) {
        const wasDoctor = session.doctorSocketId === socket.id;

        console.log(`[Telemedicine] ${wasDoctor ? 'Doctor' : 'Patient'} disconnected from ${roomName}`);

        // Si el médico se desconecta, finalizar la sesión
        if (wasDoctor) {
          session.isActive = false;
          this.io?.of('/telemedicine').to(roomName).emit('session-ended', { roomName });
        } else {
          // Si el paciente se desconecta, notificar al médico
          session.patientSocketId = undefined;
          session.patientIdentity = undefined;
          this.io?.of('/telemedicine').to(roomName).emit('patient-disconnected');
        }
      }
    }
  }

  // Cleanup de sesiones antiguas (> 24 horas)
  cleanupOldSessions() {
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
    for (const [sala, pendiente] of this.pupilometriasPendientes.entries()) {
      if (pendiente.hasta < Date.now()) this.pupilometriasPendientes.delete(sala);
    }

    for (const [roomName, session] of this.sessions.entries()) {
      if (session.createdAt.getTime() < oneDayAgo && !session.isActive) {
        console.log(`[Telemedicine] Cleaning up old session: ${roomName}`);
        this.sessions.delete(roomName);
      }
    }
  }

  // Método para obtener info de sesión (para endpoints REST)
  getSession(roomName: string): TelemedicineSession | undefined {
    return this.sessions.get(roomName);
  }

  // Obtener todas las sesiones activas
  getActiveSessions(): TelemedicineSession[] {
    return Array.from(this.sessions.values()).filter(s => s.isActive);
  }
}

export const telemedicineSocketService = new TelemedicineSocketService();

// Cleanup cada hora
setInterval(() => {
  telemedicineSocketService.cleanupOldSessions();
}, 60 * 60 * 1000);
