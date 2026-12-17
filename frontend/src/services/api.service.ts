import axios, { AxiosInstance } from 'axios';

// En producción (Digital Ocean), el frontend se sirve desde el mismo backend
// entonces usamos URL relativa (vacía). En desarrollo, apuntamos a localhost:3000
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

// Interfaz para el historial de consultas anteriores
// Forma de analisis_postincapacidad.resumen_medico (BSL-PLATAFORMA2, src/helpers/postincapacidad-resumen.js).
export interface ResumenPostincapacidad {
  soportes: number;
  soportesQueCertifican: number;
  diasCertificados: number;
  diasSinSoporte: number;
  periodo: { desde: string; hasta: string; dias: number } | null;
  tramos: { desde: string; hasta: string; dias: number }[];
  vacios: { desde: string; hasta: string; dias: number }[];
  dia120: boolean;
  dia180: boolean;
  porNivel: { nivel: string; dias: number; soportes: number }[];
  origenes: string[];
  diagnosticos: { codigo: string; descripcion: string; soportes: number }[];
  prestadores: string[];
  alertas: { titulo: string; detalle: string; queHacer: string; origen: string }[];
  alertasTotal: number;
}

export interface ResumenPostincapacidadData {
  disponible: boolean;
  resumen: ResumenPostincapacidad | null;
  origen: string | null;
  completadoAt: string | null;
  enCurso: boolean;
  fallo: boolean;
  documentosSinEnviar: number;
  hayDocumentos: boolean;
  analisisSinResumen: boolean;
  contextoCaso?: string | null;   // lo que escribió la empresa al agendar
}

export interface PatientHistoryRecord {
  _id: string;
  numeroId: string;
  fechaConsulta: string | null;
  fechaAtencion: string | null;
  medico: string | null;
  mdDx1: string | null;
  mdDx2: string | null;
  mdConceptoFinal: string | null;
  mdAntecedentes: string | null;
  mdObsParaMiDocYa: string | null;
  mdObservacionesCertificado: string | null;
  mdRecomendacionesMedicasAdicionales: string | null;
  tipoExamen: string | null;
  talla: string | null;
  peso: string | null;
  atendido: string | null;
  /** Consulta de medicina general cerrada (teleconsultas de MOK): null si la orden es ocupacional. */
  medicinaGeneral?: {
    motivo: string | null;
    enfermedadActual: string | null;
    antecedentes: string | null;
    examenFisico: string | null;
    diagnosticos: Array<{ codigo: string; descripcion?: string; tipo?: string }> | null;
    analisis: string | null;
    plan: string | null;
    recomendaciones: string | null;
    formula: Array<{ medicamento?: string; concentracion?: string; dosis?: string; via?: string; frecuencia?: string; duracion_dias?: number | string; cantidad?: string; indicaciones?: string }> | null;
  } | null;
}

// ----- Consulta de medicina general -----
// Formas de los JSON: las de la migración 0018_medicina_general.sql de BSL-PLATAFORMA2.

/** ¿La orden es de medicina general? (mismo criterio que el backend: sin importar mayúsculas). */
export const esOrdenMedicinaGeneral = (tipoExamen?: string | null): boolean =>
  (tipoExamen || '').trim().toLowerCase() === 'medicina general';

/** Ya no se usa: era la sesión con PIN (quitado el 15-dic-2026). */
export interface SesionMedicinaGeneral {
  token: string;
  medico: string;
  expira_at: string;
}

// Sin PIN (15-dic-2026): el "token" es el alias del médico asignado a la orden.
const cabeceraSesion = (medico: string) => ({ 'X-Medico': medico });

export interface SoportePaciente {
  id: number;
  nombre_archivo: string;
  mime_type: string;
  bytes: number;
  creado_at: string;
}

export interface Cie10 {
  codigo: string;
  descripcion: string;
}

export type TipoDiagnostico = 'principal' | 'relacionado';
export type ClaseDiagnostico = 'impresion' | 'confirmado_nuevo' | 'confirmado_repetido';

export interface DiagnosticoMG {
  codigo: string;
  descripcion: string; // la pone el servidor desde cie10; la que mande el navegador se ignora
  tipo: TipoDiagnostico;
  clase: ClaseDiagnostico;
}

export interface ItemFormulaMG {
  medicamento: string;
  concentracion: string | null;
  forma: string | null;
  dosis: string;
  via: string;
  frecuencia: string;
  duracion_dias: number | string;
  cantidad: string;
  indicaciones: string | null;
}

export interface ItemOrdenMG {
  tipo: 'laboratorio' | 'imagen' | 'remision' | 'otro';
  descripcion: string;
  indicaciones: string | null;
}

export interface IncapacidadMG {
  dias: number | string;
  desde: string;
  hasta?: string; // la calcula el servidor
  origen: 'enfermedad_general' | 'accidente_trabajo' | 'enfermedad_laboral';
  diagnostico: string;
}

export interface OrdenMedicinaGeneral {
  _id: string;
  numeroId: string | null;
  tipoDocumento: string | null;
  primerNombre: string | null;
  segundoNombre: string | null;
  primerApellido: string | null;
  segundoApellido: string | null;
  fecha_nacimiento: string | null;
  genero_biologico: string | null;
  celular: string | null;
  email: string | null;
  codEmpresa: string | null;
  empresa: string | null;
  tipoExamen: string | null;
  medico: string | null;
  motivoConsulta: string | null;
  fechaAtencion: string | null;
}

type SignoVitalMG =
  | 'ta_sistolica'
  | 'ta_diastolica'
  | 'frecuencia_cardiaca'
  | 'frecuencia_respiratoria'
  | 'temperatura'
  | 'saturacion'
  | 'peso_kg'
  | 'talla_cm';

type TextoMG =
  | 'motivo_consulta'
  | 'enfermedad_actual'
  | 'antecedentes'
  | 'revision_sistemas'
  | 'examen_fisico'
  | 'analisis'
  | 'plan_manejo'
  | 'recomendaciones';

export type ConsultaMedicinaGeneralPayload = { [K in TextoMG]: string | null } & {
  [K in SignoVitalMG]: number | string | null;
} & {
  medico: string | null;
  diagnosticos: Array<Pick<DiagnosticoMG, 'codigo' | 'tipo' | 'clase'> & { descripcion?: string }>;
  formula: ItemFormulaMG[];
  ordenes: ItemOrdenMG[];
  incapacidad: IncapacidadMG | null;
};

export type ConsultaMedicinaGeneral = { [K in TextoMG]: string | null } & {
  [K in SignoVitalMG]: number | null;
} & {
  tenant_id: string;
  orden_id: string;
  medico: string;
  diagnosticos: DiagnosticoMG[];
  formula: ItemFormulaMG[];
  ordenes: ItemOrdenMG[];
  incapacidad: IncapacidadMG | null;
  cerrada_at: string | null;
  creado_at: string;
  actualizado_at: string;
};

/** Un mensaje del chat de WhatsApp (entrante = del paciente, saliente = del panel). */
export interface WaMensaje {
  id: number;
  direccion: 'entrante' | 'saliente';
  contenido: string;
  tipoMensaje?: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  createdAt: string;
}

/**
 * Credenciales de ingreso a la videollamada devueltas por POST /api/video/token.
 * El backend decide el provider (Twilio o Amazon Chime) vía la variable de
 * entorno VIDEO_PROVIDER; el campo `provider` le dice al frontend qué SDK usar.
 *
 * - Twilio: { provider: 'twilio', identity, roomName, token }
 * - Chime:  { provider: 'chime', identity, roomName, meeting, attendee }
 *   `meeting`/`attendee` son las respuestas crudas (PascalCase) de
 *   CreateMeetingCommand/CreateAttendeeCommand del AWS SDK v3, tal como las
 *   espera el constructor `MeetingSessionConfiguration(meeting, attendee)` de
 *   amazon-chime-sdk-js.
 */
export interface VideoJoinInfo {
  provider: 'twilio' | 'chime';
  identity: string;
  roomName: string;
  token?: string;
  meeting?: unknown;
  attendee?: unknown;
}

class ApiService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  // ----- Chat de WhatsApp (panel médico) -----
  async getWhatsappMensajes(
    celular: string
  ): Promise<{ success: boolean; celular: string; mensajes: WaMensaje[] }> {
    const res = await this.client.get(`/api/whatsapp-chat/mensajes`, { params: { celular } });
    return res.data;
  }

  async sendWhatsappReply(
    celular: string,
    texto: string
  ): Promise<{ success: boolean; mensaje?: WaMensaje; error?: string; hint?: string }> {
    const res = await this.client.post(`/api/whatsapp-chat/mensajes`, { celular, texto });
    return res.data;
  }

  /** URL (para <img>/<a>) de un adjunto de Twilio servido por el proxy del backend. */
  whatsappMediaUrl(twilioUrl: string): string {
    return `${API_BASE_URL}/api/whatsapp-chat/media?url=${encodeURIComponent(twilioUrl)}`;
  }

  /**
   * Obtener las credenciales de ingreso a la videollamada (Twilio o Chime,
   * según decida el backend). Úsala en vez de `getVideoToken` para poder
   * leer `provider` y elegir el motor de video correcto.
   */
  /**
   * Telemetría de diagnóstico del cliente → log del servidor. Nunca await, nunca
   * lanza: un problema de telemetría jamás debe afectar la videollamada.
   */
  reportClientDiag(
    roomName: string,
    evento:
      | 'session-info'
      | 'connection-poor'
      | 'background-applied'
      | 'background-disabled'
      | 'audio-blocked'
      | 'audio-unlocked',
    datos?: Record<string, string | number | boolean>,
    identity?: string,
    role?: 'doctor' | 'patient'
  ): void {
    try {
      void this.client
        .post('/api/video/events/client-diag', { roomName, identity, role, evento, datos })
        .catch(() => undefined);
    } catch {
      /* jamás romper la llamada por telemetría */
    }
  }

  async getVideoJoinInfo(
    identity: string,
    roomName: string,
    role?: 'doctor' | 'patient'
  ): Promise<VideoJoinInfo> {
    // `role` viaja para que el backend permita al médico reingresar a una sala
    // que quedó marcada como finalizada (recarga, caída de red, cierre por error).
    const response = await this.client.post('/api/video/token', {
      identity,
      roomName,
      role,
    });

    return response.data.data;
  }

  /**
   * @deprecated Usa `getVideoJoinInfo`. Se mantiene por compatibilidad hacia
   * atrás; lanza si el backend está sirviendo el provider Chime (que no
   * devuelve `token`, sino `meeting`/`attendee`).
   */
  async getVideoToken(identity: string, roomName: string): Promise<string> {
    const joinInfo = await this.getVideoJoinInfo(identity, roomName);
    if (!joinInfo.token) {
      throw new Error('getVideoToken() no soporta el provider "chime"; usa getVideoJoinInfo().');
    }
    return joinInfo.token;
  }

  /**
   * Crear una sala de video
   */
  async createRoom(roomName: string, type?: 'group' | 'peer-to-peer' | 'group-small') {
    const response = await this.client.post('/api/video/rooms', {
      roomName,
      type,
    });

    return response.data.data;
  }

  /**
   * Obtener información de una sala
   */
  async getRoom(roomName: string) {
    const response = await this.client.get(`/api/video/rooms/${roomName}`);
    return response.data.data;
  }

  /**
   * Finalizar una sala
   */
  async endRoom(roomName: string) {
    const response = await this.client.post(`/api/video/rooms/${roomName}/end`);
    return response.data.data;
  }

  /**
   * Listar participantes
   */
  async listParticipants(roomName: string) {
    const response = await this.client.get(`/api/video/rooms/${roomName}/participants`);
    return response.data.data;
  }

  /**
   * Registrar que un participante se conectó (para reportes)
   */
  async trackParticipantConnected(
    roomName: string,
    identity: string,
    role: 'doctor' | 'patient',
    documento?: string,
    medicoCode?: string,
    historiaId?: string
  ): Promise<void> {
    await this.client.post('/api/video/events/participant-connected', {
      roomName,
      identity,
      role,
      documento,
      medicoCode,
      historiaId,
    });
  }

  /**
   * Registrar que un participante se desconectó (para reportes)
   */
  async trackParticipantDisconnected(roomName: string, identity: string): Promise<void> {
    await this.client.post('/api/video/events/participant-disconnected', {
      roomName,
      identity,
    });
  }

  /**
   * Obtener lista de pacientes actualmente conectados
   * @param medicoCode - Opcional: filtrar solo pacientes de este médico
   */
  async getConnectedPatients(medicoCode?: string): Promise<Array<{ documento: string; roomName: string; identity: string; connectedAt: string }>> {
    const url = medicoCode
      ? `/api/video/events/connected-patients?medicoCode=${encodeURIComponent(medicoCode)}`
      : '/api/video/events/connected-patients';
    const response = await this.client.get(url);
    return response.data.data;
  }

  /**
   * Enviar mensaje de WhatsApp con template aprobado de Twilio
   * Template: "Hola {{2}}. Te escribimos de BSL. Tienes una consulta médica programada con el Dr. {{3}}..."
   * Button URL: https://medico-bsl.com/patient/{{1}}
   *
   * @param phone - Número de teléfono sin el prefijo + (ejemplo: 573001234567)
   * @param roomNameWithParams - Path completo con query params (ejemplo: "consulta-abc123?nombre=Juan&apellido=Perez&documento=123&doctor=JUAN")
   * @param patientName - Primer nombre del paciente (para {{2}} en el mensaje)
   * @param doctorCode - Código del doctor (para {{3}} en el mensaje)
   */
  async sendWhatsApp(
    phone: string,
    roomNameWithParams: string,
    patientName: string,
    doctorCode: string
  ): Promise<void> {
    await this.client.post('/api/video/whatsapp/send', {
      phone,
      roomNameWithParams,
      patientName,
      doctorCode,
    });
  }

  /**
   * Enviar mensaje de WhatsApp para una "consulta suelta" (paciente sin orden previa).
   * Usa el template `videoconsulta_suelta`.
   *
   * @param phone - Número de teléfono sin el prefijo + (ejemplo: 573001234567)
   * @param roomNameWithParams - Path completo con query params de la sala del paciente
   * @param nombre - Nombre del paciente (para {{1}} en el mensaje)
   * @param empresa - Empresa del paciente (para {{2}} en el mensaje)
   */
  async sendWhatsAppSuelta(
    phone: string,
    roomNameWithParams: string,
    nombre: string,
    empresa: string
  ): Promise<void> {
    await this.client.post('/api/video/whatsapp/send-suelta', {
      phone,
      roomNameWithParams,
      nombre,
      empresa,
    });
  }

  /**
   * Obtener historia clínica de un paciente
   */
  async getMedicalHistory(historiaId: string): Promise<any> {
    const response = await this.client.get(`/api/video/medical-history/${historiaId}`);
    return response.data.data;
  }

  /**
   * Obtener historial de consultas anteriores de un paciente por su documento de identidad
   * @param numeroId - Documento de identidad del paciente
   * @returns Array de consultas anteriores ordenadas por fecha descendente
   */
  async getPatientHistory(numeroId: string): Promise<PatientHistoryRecord[]> {
    const response = await this.client.get(`/api/video/medical-history/patient/${numeroId}`);
    return response.data.data;
  }

  /**
   * Resumen de la historia post-incapacidad que subió el paciente (lo arma BSL-PLATAFORMA2).
   */
  async getResumenPostincapacidad(historiaId: string): Promise<ResumenPostincapacidadData> {
    const response = await this.client.get(`/api/video/medical-history/${historiaId}/resumen-postincapacidad`);
    return response.data.data;
  }

  /**
   * Actualizar historia clínica de un paciente
   */
  async updateMedicalHistory(payload: {
    historiaId: string;
    mdAntecedentes?: string;
    mdObsParaMiDocYa?: string;
    mdObservacionesCertificado?: string;
    mdRecomendacionesMedicasAdicionales?: string;
    mdConceptoFinal?: string;
    mdDx1?: string;
    mdDx2?: string;
    talla?: string;
    peso?: string;
    cargo?: string;
    // Datos base del paciente: solo se envían en consultas "sueltas" (registro
    // inexistente) para que el backend cree la historia clínica al guardar.
    numeroId?: string;
    primerNombre?: string;
    primerApellido?: string;
    celular?: string;
    empresa?: string;
    medico?: string;
    tipoExamen?: string;
  }): Promise<void> {
    await this.client.post('/api/video/medical-history', payload);
  }

  // ----- Consulta de medicina general (órdenes con tipoExamen 'Medicina general') -----

  /** Typeahead CIE-10: por código (J02, j02.9) o por palabras de la descripción. */
  async buscarCie10(q: string): Promise<Cie10[]> {
    const res = await this.client.get('/api/video/medicina-general/cie10', { params: { q } });
    return res.data;
  }

  /**
   * Ingreso del médico con su PIN de 6 dígitos → token de sesión (12 h).
   * 401 = médico o PIN incorrectos; 429 = bloqueado 15 minutos por intentos fallidos.
   */
  async iniciarSesionMedicinaGeneral(medico: string, pin: string): Promise<SesionMedicinaGeneral> {
    const res = await this.client.post('/api/video/medicina-general/sesion', { medico, pin });
    return res.data;
  }

  /** La orden y la consulta guardada (null si aún no hay borrador). 401 SESION_REQUERIDA sin sesión. */
  async getMedicinaGeneral(
    historiaId: string,
    token: string
  ): Promise<{ orden: OrdenMedicinaGeneral; consulta: ConsultaMedicinaGeneral | null }> {
    const res = await this.client.get(`/api/video/medicina-general/${encodeURIComponent(historiaId)}`, {
      headers: cabeceraSesion(token),
    });
    return res.data;
  }

  /** Historia única de la persona de esta orden, con el detalle de medicina general (solo médico asignado). */
  async getHistorialMedicinaGeneral(historiaId: string, token: string): Promise<PatientHistoryRecord[]> {
    const res = await this.client.get(`/api/video/medicina-general/${encodeURIComponent(historiaId)}/historial`, {
      headers: cabeceraSesion(token),
    });
    return Array.isArray(res.data?.data) ? res.data.data : [];
  }

  /** Documentos que subió el paciente de una teleconsulta de aliado (fotos o PDF). */
  async getSoportesPaciente(historiaId: string, token: string): Promise<SoportePaciente[]> {
    const res = await this.client.get(`/api/video/medicina-general/${encodeURIComponent(historiaId)}/soportes`, {
      headers: cabeceraSesion(token),
    });
    return Array.isArray(res.data?.data) ? res.data.data : [];
  }

  /** Un documento del paciente como Blob (para verlo en el modal sin dejar el archivo en un link). */
  async getSoportePaciente(historiaId: string, id: number, token: string): Promise<Blob> {
    const res = await this.client.get(
      `/api/video/medicina-general/${encodeURIComponent(historiaId)}/soportes/${id}`,
      { headers: cabeceraSesion(token), responseType: 'blob' }
    );
    return res.data as Blob;
  }

  /** Guarda el borrador (upsert). Error 400 trae { error, campo }; 409 si ya está cerrada. */
  async guardarMedicinaGeneral(
    historiaId: string,
    payload: ConsultaMedicinaGeneralPayload,
    token: string
  ): Promise<ConsultaMedicinaGeneral> {
    const res = await this.client.put(`/api/video/medicina-general/${encodeURIComponent(historiaId)}`, payload, {
      headers: cabeceraSesion(token),
    });
    return res.data.consulta;
  }

  /** Cierra (firma) la consulta: después ya no se puede modificar. */
  async cerrarMedicinaGeneral(
    historiaId: string,
    payload: ConsultaMedicinaGeneralPayload,
    token: string
  ): Promise<ConsultaMedicinaGeneral> {
    const res = await this.client.post(
      `/api/video/medicina-general/${encodeURIComponent(historiaId)}/cerrar`,
      payload,
      { headers: cabeceraSesion(token) }
    );
    return res.data.consulta;
  }

  /**
   * Guarda la pupilometría que corrió el celular del paciente en HistoriaClinica."pruebaPupilas".
   * Solo el médico asignado a la orden (403 si es otro). Un reintento la reemplaza.
   */
  async guardarPupilometria(
    historiaId: string,
    medico: string,
    resultado: unknown
  ): Promise<{ guardada: boolean; conservada: boolean; realizado: boolean; motivo?: string }> {
    const res = await this.client.post(
      `/api/video/pupilometria/${encodeURIComponent(historiaId)}`,
      { resultado },
      { headers: cabeceraSesion(medico) }
    );
    return res.data;
  }

  /**
   * Generar sugerencias médicas con IA
   */
  async generateAISuggestions(patientData: any): Promise<string> {
    const response = await this.client.post('/api/video/ai-suggestions', {
      patientData,
    });
    return response.data.data.suggestions;
  }

  /**
   * Transcribir el audio de una consulta y extraer campos clínicos con IA.
   * Sube el audio crudo (Blob de MediaRecorder) y devuelve la transcripción
   * más los campos sugeridos para el formulario de historia clínica.
   */
  async transcribeConsulta(
    historiaId: string,
    audio: Blob
  ): Promise<{ transcript: string; fields: Record<string, string> }> {
    const response = await this.client.post(
      `/api/video/transcribe-consulta/${historiaId}`,
      audio,
      {
        headers: { 'Content-Type': audio.type || 'application/octet-stream' },
        timeout: 180000, // hasta 3 min: subida + Whisper + GPT
      }
    );
    return response.data.data;
  }

  /**
   * Realizar llamada telefónica con Twilio Voice
   */
  async makeVoiceCall(phoneNumber: string, patientName?: string): Promise<void> {
    await this.client.post('/api/twilio/voice-call', {
      phoneNumber,
      patientName,
    });
  }
}

export default new ApiService();
