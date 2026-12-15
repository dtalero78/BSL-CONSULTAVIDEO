// Pupilometría pedida por el médico durante la videoconsulta (Daniel, 15-dic-2026).
//
// El médico la pide → al paciente se le abre la prueba de pupilas del asistente virtual
// (ASISTENTE-MEDICO-BSL, examenPupilas) → su celular devuelve el resultado → el navegador del
// médico lo guarda en la historia clínica (HistoriaClinica."pruebaPupilas"). Los mensajes van por
// el socket /telemedicine, en el cuarto `pupil:<sala>` (telemedicine-socket.service.ts).
//
// El guardado vive aquí y no en el panel: si el médico cierra el panel a mitad, igual se guarda.
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import apiService from '../services/api.service';

export type EstadoPaciente = 'recibida' | 'en-curso' | 'camara-negada' | 'cancelada' | 'camara-no-volvio';

export interface FilaPupilometria {
  label?: string;
  od?: string;
  oi?: string;
  value?: string;
  reading?: string;
  exp?: boolean;
}

export interface SeccionPupilometria {
  title?: string;
  note?: string;
  rows?: FilaPupilometria[];
  flags?: Array<[string, string]>;
}

export interface ResultadoPupilometria {
  realizado: boolean;
  motivo?: string;
  duracion_s?: number;
  secciones?: SeccionPupilometria[];
}

/** Lo que ve el médico. */
export type FaseMedico =
  | 'inactiva'
  | 'enviada'          // se pidió; el paciente aún no confirma que le llegó
  | EstadoPaciente
  | 'guardando'
  | 'guardada'
  | 'error-guardar';

/** Si en este tiempo el celular del paciente no confirma, se le avisa al médico. */
export const ESPERA_CONFIRMACION_MS = 8000;

function urlDelSocket(): string {
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || '';
  return apiBaseUrl || (import.meta.env.DEV ? 'http://localhost:3000' : window.location.origin);
}

function conectar(roomName: string): Socket {
  const socket = io(`${urlDelSocket()}/telemedicine`, {
    transports: ['websocket', 'polling'],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
  // Al reconectar se pierde el cuarto: se vuelve a entrar en cada 'connect'
  socket.on('connect', () => socket.emit('pupilometria-unirse', { roomName }));
  return socket;
}

interface OpcionesMedico {
  roomName: string;
  historiaId?: string;
  medico?: string;
  activo: boolean;
}

export function usePupilometriaMedico({ roomName, historiaId, medico, activo }: OpcionesMedico) {
  const socketRef = useRef<Socket | null>(null);
  const [conectado, setConectado] = useState(false);
  const [fase, setFase] = useState<FaseMedico>('inactiva');
  const faseRef = useRef<FaseMedico>('inactiva');
  faseRef.current = fase;
  const [resultado, setResultado] = useState<ResultadoPupilometria | null>(null);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [sinConfirmar, setSinConfirmar] = useState(false);
  // La nueva no se pudo hacer y la historia conserva la anterior, que sí se hizo
  const [conservada, setConservada] = useState(false);
  const [camaraNoVolvio, setCamaraNoVolvio] = useState(false);
  const relojRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Los datos de la orden pueden cambiar mientras el socket sigue abierto
  const ordenRef = useRef({ historiaId, medico });
  ordenRef.current = { historiaId, medico };

  const guardar = useCallback(async (r: ResultadoPupilometria) => {
    const { historiaId: id, medico: m } = ordenRef.current;
    if (!id || !m) {
      setFase('error-guardar');
      setErrorGuardar('Esta consulta no tiene orden o médico: el resultado no se pudo guardar.');
      return;
    }
    setFase('guardando');
    setErrorGuardar(null);
    try {
      const respuesta = await apiService.guardarPupilometria(id, m, r);
      setConservada(!!respuesta?.conservada);
      // Se muestra lo que quedó guardado: sin ninguna cifra medida el servidor la deja no realizada
      if (r.realizado && respuesta && respuesta.realizado === false) {
        setResultado({ realizado: false, motivo: respuesta.motivo });
      }
      setFase('guardada');
    } catch (error: any) {
      setFase('error-guardar');
      setErrorGuardar(error?.response?.data?.error || 'No se pudo guardar. Revise la conexión e intente de nuevo.');
    }
  }, []);

  useEffect(() => {
    if (!activo) return;
    const socket = conectar(roomName);
    socketRef.current = socket;
    socket.on('connect', () => setConectado(true));
    socket.on('disconnect', () => setConectado(false));
    socket.on('pupilometria-estado', (data: { estado?: string }) => {
      const estado = data?.estado;
      // La cámara de la llamada no volvió tras la prueba: es un aviso, no cambia la fase
      if (estado === 'camara-no-volvio') {
        setCamaraNoVolvio(true);
        return;
      }
      if (estado !== 'recibida' && estado !== 'en-curso' && estado !== 'camara-negada' && estado !== 'cancelada') return;
      if (!['enviada', 'recibida', 'en-curso', 'camara-negada'].includes(faseRef.current)) return;
      faseRef.current = estado;
      if (relojRef.current) clearTimeout(relojRef.current);
      setSinConfirmar(false);
      setFase(estado);
    });
    socket.on('pupilometria-resultado', (data: { resultado?: ResultadoPupilometria }) => {
      const r = data?.resultado;
      if (!r || typeof r !== 'object' || typeof r.realizado !== 'boolean') return;
      // Solo si este navegador la pidió y la está esperando: nada llega a la historia sin pedirlo
      if (!['enviada', 'recibida', 'en-curso', 'camara-negada'].includes(faseRef.current)) return;
      if (relojRef.current) clearTimeout(relojRef.current);
      faseRef.current = 'guardando';
      setResultado(r);
      void guardar(r);
    });
    return () => {
      if (relojRef.current) clearTimeout(relojRef.current);
      socket.disconnect();
      socketRef.current = null;
      setConectado(false);
    };
  }, [activo, roomName, guardar]);

  const pedir = useCallback(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    setResultado(null);
    setErrorGuardar(null);
    setSinConfirmar(false);
    setConservada(false);
    setCamaraNoVolvio(false);
    faseRef.current = 'enviada';
    setFase('enviada');
    socket.emit('pupilometria-iniciar', { roomName });
    if (relojRef.current) clearTimeout(relojRef.current);
    relojRef.current = setTimeout(() => setSinConfirmar(true), ESPERA_CONFIRMACION_MS);
  }, [roomName]);

  /** Solo antes de que el paciente toque Empezar: una prueba en curso no se puede cortar. */
  const cancelar = useCallback(() => {
    socketRef.current?.emit('pupilometria-cancelar', { roomName });
    if (relojRef.current) clearTimeout(relojRef.current);
    setSinConfirmar(false);
    faseRef.current = 'inactiva';
    setFase('inactiva');
  }, [roomName]);

  const reintentarGuardar = useCallback(() => {
    if (resultado) void guardar(resultado);
  }, [resultado, guardar]);

  return { conectado, fase, resultado, errorGuardar, sinConfirmar, conservada, camaraNoVolvio, pedir, cancelar, reintentarGuardar };
}

interface OpcionesPaciente {
  roomName: string;
  activo: boolean;
}

/** Lado del paciente: cuenta las solicitudes del médico y le devuelve estado y resultado. */
export function usePupilometriaPaciente({ roomName, activo }: OpcionesPaciente) {
  const socketRef = useRef<Socket | null>(null);
  const [solicitud, setSolicitud] = useState(0);
  const [cancelacion, setCancelacion] = useState(0);

  useEffect(() => {
    if (!activo) return;
    const socket = conectar(roomName);
    socketRef.current = socket;
    socket.on('pupilometria-iniciar', () => setSolicitud((n) => n + 1));
    socket.on('pupilometria-cancelar', () => setCancelacion((n) => n + 1));
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [activo, roomName]);

  const enviarEstado = useCallback(
    (estado: EstadoPaciente) => socketRef.current?.emit('pupilometria-estado', { roomName, estado }),
    [roomName]
  );
  const enviarResultado = useCallback(
    (resultado: ResultadoPupilometria) => socketRef.current?.emit('pupilometria-resultado', { roomName, resultado }),
    [roomName]
  );

  return { solicitud, cancelacion, enviarEstado, enviarResultado };
}
