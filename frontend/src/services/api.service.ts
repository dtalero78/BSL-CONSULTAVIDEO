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
}

/** Un mensaje del chat de WhatsApp (entrante = del paciente, saliente = del panel). */
export interface WaMensaje {
  id: number;
  direccion: 'entrante' | 'saliente';
  contenido: string;
  tipoMensaje?: string;
  mediaUrl?: string | null;
  createdAt: string;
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

  /**
   * Obtener token de acceso para Twilio Video
   */
  async getVideoToken(identity: string, roomName: string): Promise<string> {
    const response = await this.client.post('/api/video/token', {
      identity,
      roomName,
    });

    return response.data.data.token;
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
