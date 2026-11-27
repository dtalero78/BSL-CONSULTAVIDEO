import { Request, Response } from 'express';
import { videoProvider, RoomCompletedError } from '../services/video';
import { chimeRecordingService } from '../services/video/chime-recording.service';
import { transcribeService } from '../services/video/transcribe.service';
import { sessionTracker } from '../services/session-tracker.service';
import whatsappService from '../services/whatsapp.service';
import medicalHistoryService from '../services/medical-history.service';
import postincapacidadResumenService from '../services/postincapacidad-resumen.service';
import openaiService from '../services/openai.service';
import consultaTranscriptionService from '../services/consulta-transcription.service';
import postgresService from '../services/postgres.service';
import emailService from '../services/email.service';
import tenantService from '../services/tenant.service';

class VideoController {
  /**
   * Generar token de acceso para una sala de video
   * POST /api/video/token
   * Body: { identity: string, roomName: string }
   */
  async generateToken(req: Request, res: Response): Promise<void> {
    try {
      const { identity, roomName, role } = req.body;

      if (!identity || !roomName) {
        res.status(400).json({
          error: 'Identity and roomName are required',
        });
        return;
      }

      // El provider asegura la sala y devuelve las credenciales de ingreso.
      // Lanza RoomCompletedError si la sala ya finalizó (→ 403, sin reingreso).
      // El médico está exento: reingresar reabre la sala (ver IVideoProvider.join).
      let joinInfo;
      try {
        joinInfo = await videoProvider.join({ identity, roomName, role });
      } catch (err) {
        if (err instanceof RoomCompletedError) {
          console.warn(`[Video] Reingreso rechazado: sala ${roomName} finalizada (${identity}, role=${role || 'sin rol'})`);
          res.status(403).json({
            error: 'Room has been completed',
            message: 'Esta videollamada ya finalizó y no se puede volver a ingresar.',
          });
          return;
        }
        throw err;
      }

      // Respuesta con `provider` para que el frontend elija el SDK correcto:
      //   twilio → { provider, token, identity, roomName }
      //   chime  → { provider, meeting, attendee, identity, roomName }
      res.status(200).json({
        success: true,
        data: joinInfo,
      });
    } catch (error) {
      console.error('Error generating token:', error);
      res.status(500).json({
        error: 'Failed to generate token',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Crear una nueva sala de video
   * POST /api/video/rooms
   * Body: { roomName: string, type?: 'group' | 'peer-to-peer' | 'group-small' }
   */
  async createRoom(req: Request, res: Response): Promise<void> {
    try {
      const { roomName } = req.body;

      if (!roomName) {
        res.status(400).json({
          error: 'roomName is required',
        });
        return;
      }

      const room = await videoProvider.createRoom(roomName);

      res.status(201).json({
        success: true,
        data: room,
      });
    } catch (error) {
      console.error('Error creating room:', error);
      res.status(500).json({
        error: 'Failed to create room',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Obtener información de una sala
   * GET /api/video/rooms/:roomName
   */
  async getRoom(req: Request, res: Response): Promise<void> {
    try {
      const { roomName } = req.params;

      const room = await videoProvider.getRoom(roomName);

      if (!room) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }

      res.status(200).json({
        success: true,
        data: room,
      });
    } catch (error) {
      console.error('Error fetching room:', error);
      res.status(500).json({
        error: 'Failed to fetch room',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Finalizar una sala de video
   * POST /api/video/rooms/:roomName/end
   */
  async endRoom(req: Request, res: Response): Promise<void> {
    try {
      const { roomName } = req.params;

      const room = await videoProvider.endRoom(roomName);

      res.status(200).json({
        success: true,
        data: room,
      });
    } catch (error) {
      console.error('Error ending room:', error);
      res.status(500).json({
        error: 'Failed to end room',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Listar participantes de una sala
   * GET /api/video/rooms/:roomName/participants
   */
  async listParticipants(req: Request, res: Response): Promise<void> {
    try {
      const { roomName } = req.params;

      const participants = await videoProvider.listParticipants(roomName);

      res.status(200).json({
        success: true,
        data: participants,
      });
    } catch (error) {
      console.error('Error listing participants:', error);
      res.status(500).json({
        error: 'Failed to list participants',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Desconectar un participante
   * POST /api/video/rooms/:roomName/participants/:participantSid/disconnect
   */
  async disconnectParticipant(req: Request, res: Response): Promise<void> {
    try {
      const { roomName, participantSid } = req.params;

      const result = await videoProvider.disconnectParticipant(
        roomName,
        participantSid
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error('Error disconnecting participant:', error);
      res.status(500).json({
        error: 'Failed to disconnect participant',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Registrar que un participante se conectó
   * POST /api/video/events/participant-connected
   * Body: { roomName: string, identity: string, role: 'doctor' | 'patient', documento?: string, medicoCode?: string }
   */
  async trackParticipantConnected(req: Request, res: Response): Promise<void> {
    try {
      const { roomName, identity, role, documento, medicoCode, historiaId } = req.body;

      if (!roomName || !identity || !role) {
        res.status(400).json({
          error: 'roomName, identity, and role are required',
        });
        return;
      }

      if (role !== 'doctor' && role !== 'patient') {
        res.status(400).json({
          error: 'role must be either "doctor" or "patient"',
        });
        return;
      }

      sessionTracker.trackParticipantConnected(roomName, identity, role, documento, medicoCode, historiaId);

      res.status(200).json({
        success: true,
        message: 'Participant connection tracked',
      });
    } catch (error) {
      console.error('Error tracking participant connection:', error);
      res.status(500).json({
        error: 'Failed to track participant connection',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Registrar que un participante se desconectó
   * POST /api/video/events/participant-disconnected
   * Body: { roomName: string, identity: string }
   */
  async trackParticipantDisconnected(req: Request, res: Response): Promise<void> {
    try {
      const { roomName, identity } = req.body;

      if (!roomName || !identity) {
        res.status(400).json({
          error: 'roomName and identity are required',
        });
        return;
      }

      sessionTracker.trackParticipantDisconnected(roomName, identity);

      res.status(200).json({
        success: true,
        message: 'Participant disconnection tracked',
      });
    } catch (error) {
      console.error('Error tracking participant disconnection:', error);
      res.status(500).json({
        error: 'Failed to track participant disconnection',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Telemetría del cliente (navegador) → log del servidor.
   * POST /api/video/events/client-diag
   *
   * Los médicos no son técnicos: no se les puede pedir que abran la consola. Esto
   * trae las señales que importan al log de la app (CloudWatch), donde se buscan
   * con `aws logs ... | grep ClientDiag`:
   *   [ClientDiag] sala=... role=doctor session-info nucleos=8 ramGb=8 red=4g ...
   *   [ClientDiag] sala=... role=doctor connection-poor subidaKbps=120 rttMs=380
   *   [ClientDiag] sala=... role=doctor background-applied 640x360@15
   *
   * Nunca falla hacia el cliente: responde 204 pase lo que pase — un problema de
   * telemetría jamás debe romper una videollamada.
   */
  async trackClientDiag(req: Request, res: Response): Promise<void> {
    try {
      const EVENTOS = [
        'session-info',
        'connection-poor',
        'background-applied',
        'background-disabled',
        'audio-blocked',
        'audio-unlocked',
      ];
      const { roomName, identity, role, evento, datos } = req.body || {};
      if (typeof roomName === 'string' && roomName && EVENTOS.includes(evento)) {
        const detalle =
          datos && typeof datos === 'object'
            ? Object.entries(datos)
                .map(([k, v]) => `${k}=${v}`)
                .join(' ')
            : '';
        console.log(
          `[ClientDiag] sala=${roomName} role=${role ?? '?'} identity=${identity ?? '?'} ${evento} ${detalle}`.trim()
        );
      }
    } catch {
      /* la telemetría nunca rompe nada */
    }
    res.status(204).end();
  }

  /**
   * Enviar mensaje de WhatsApp usando template aprobado
   * POST /api/video/whatsapp/send
   * Body: { phone: string, roomNameWithParams: string, patientName: string, doctorCode: string }
   *
   * Usa el template aprobado de Twilio con variables:
   * Template: "Hola {{2}}. Te escribimos de BSL. Tienes una consulta médica programada con el Dr. {{3}}..."
   * Button URL: https://medico-bsl.com/patient/{{1}}
   */
  async sendWhatsApp(req: Request, res: Response): Promise<void> {
    try {
      const { phone, roomNameWithParams, patientName, doctorCode } = req.body;

      if (!phone || !roomNameWithParams || !patientName || !doctorCode) {
        res.status(400).json({
          error: 'phone, roomNameWithParams, patientName, and doctorCode are required',
        });
        return;
      }

      // Resolver tenant por hostname del request
      const hostname = req.hostname || (req.headers.host || '').split(':')[0];
      const tenant = await tenantService.getByHostname(hostname);
      const baseUrl = process.env.APP_URL || 'https://medico-bsl.com';

      // Usar template aprobado con variables para pacientes (credenciales del tenant)
      const result = await whatsappService.sendTemplateMessage(
        phone,
        roomNameWithParams,
        patientName,
        doctorCode,
        tenant.id
      );

      if (result.success) {
        // Registrar el mensaje directamente en PostgreSQL para que aparezca en el chat
        try {
          const videoCallUrl = `${baseUrl}/patient/${roomNameWithParams}`;
          const messageBody = `Hola ${patientName}. Te escribimos de ${tenant.nombre}. Tienes una consulta médica programada con el Dr. ${doctorCode}.\n\nLink de videollamada: ${videoCallUrl}`;

          // Formatear número de teléfono con prefijo +
          const phoneWithPlus = phone.startsWith('+') ? phone : `+${phone}`;

          await postgresService.registrarMensajeSaliente(
            phoneWithPlus,
            messageBody,
            result.messageSid || '',
            patientName
          );

          console.log(`✅ Mensaje registrado en PostgreSQL para ${phoneWithPlus}`);
        } catch (registerError) {
          // No fallar si el registro en PostgreSQL falla
          console.error('⚠️ Error registrando mensaje en PostgreSQL:', registerError);
        }

        // Enviar email con link de videollamada (async, no bloquea)
        try {
          // Extraer historiaId del roomNameWithParams (param "documento")
          const paramsStr = roomNameWithParams.split('?')[1] || '';
          const urlParams = new URLSearchParams(paramsStr);
          const historiaId = urlParams.get('documento');

          if (historiaId) {
            // Buscar correo del paciente en HistoriaClinica o formularios
            const client = await postgresService.getClient();
            if (client) {
            const emailResult = await client.query(
              `SELECT COALESCE(h.correo, h."email", (SELECT f.email FROM formularios f WHERE f.wix_id = h."_id" LIMIT 1)) as correo
               FROM "HistoriaClinica" h WHERE h."_id" = $1`,
              [historiaId]
            );
            client.release();

            const correo = emailResult.rows[0]?.correo;
            if (correo) {
              const videoCallUrl = `${baseUrl}/patient/${roomNameWithParams}`;
              emailService.enviarEmailVideoConsulta({
                correo,
                nombrePaciente: patientName,
                doctorCode,
                videoCallUrl,
                tenantNombre: tenant.nombre,
              }).catch(err => console.error('Error enviando email video consulta:', err));
            }
            }
          }
        } catch (emailError) {
          console.error('⚠️ Error enviando email de video consulta:', emailError);
        }

        res.status(200).json({
          success: true,
          message: 'WhatsApp template sent successfully',
          messageSid: result.messageSid,
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error || 'Failed to send WhatsApp template',
        });
      }
    } catch (error) {
      console.error('Error sending WhatsApp:', error);
      res.status(500).json({
        error: 'Failed to send WhatsApp',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Enviar mensaje de WhatsApp para una "consulta suelta" (paciente sin orden previa).
   * POST /api/video/whatsapp/send-suelta
   * Body: { phone: string, roomNameWithParams: string, nombre: string, empresa: string }
   *
   * Usa el template aprobado `videoconsulta_suelta` (SID en TWILIO_TEMPLATE_VIDEOCONSULTA_SUELTA):
   * Body:   "Hola {{1}}, vas a realizar la consulta médica de {{2}}.\n\nPara conectarte haz clic en el botón."
   * Botón:  URL https://medico-bsl.com/patient/{{3}}   ({{3}} = roomNameWithParams)
   */
  async sendWhatsAppSuelta(req: Request, res: Response): Promise<void> {
    try {
      const { phone, roomNameWithParams, nombre, empresa } = req.body;

      if (!phone || !roomNameWithParams || !nombre || !empresa) {
        res.status(400).json({
          error: 'phone, roomNameWithParams, nombre, and empresa are required',
        });
        return;
      }

      const sueltaTemplateSid = process.env.TWILIO_TEMPLATE_VIDEOCONSULTA_SUELTA;
      if (!sueltaTemplateSid) {
        res.status(500).json({
          success: false,
          error: 'Template de consulta suelta no configurado (TWILIO_TEMPLATE_VIDEOCONSULTA_SUELTA)',
        });
        return;
      }

      // Resolver tenant por hostname del request
      const hostname = req.hostname || (req.headers.host || '').split(':')[0];
      const tenant = await tenantService.getByHostname(hostname);
      const baseUrl = process.env.APP_URL || 'https://medico-bsl.com';

      // Template genérico por contentSid: {{1}}=nombre, {{2}}=empresa, {{3}}=roomNameWithParams
      const result = await whatsappService.sendContentTemplate(
        phone,
        sueltaTemplateSid,
        {
          '1': nombre,
          '2': empresa,
          '3': roomNameWithParams,
        },
        tenant.id
      );

      if (result.success) {
        // Registrar el mensaje en PostgreSQL para que aparezca en el chat de WhatsApp
        try {
          const videoCallUrl = `${baseUrl}/patient/${roomNameWithParams}`;
          const messageBody = `Hola ${nombre}, vas a realizar la consulta médica de ${empresa}.\n\nPara conectarte haz clic en el botón.\n\n${videoCallUrl}`;
          const phoneWithPlus = phone.startsWith('+') ? phone : `+${phone}`;

          await postgresService.registrarMensajeSaliente(
            phoneWithPlus,
            messageBody,
            result.messageSid || '',
            nombre
          );
          console.log(`✅ Mensaje suelto registrado en PostgreSQL para ${phoneWithPlus}`);
        } catch (registerError) {
          console.error('⚠️ Error registrando mensaje suelto en PostgreSQL:', registerError);
        }

        res.status(200).json({
          success: true,
          message: 'WhatsApp (consulta suelta) sent successfully',
          messageSid: result.messageSid,
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error || 'Failed to send WhatsApp template (suelta)',
        });
      }
    } catch (error) {
      console.error('Error sending WhatsApp (suelta):', error);
      res.status(500).json({
        error: 'Failed to send WhatsApp (suelta)',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Obtener historia clínica de un paciente por _id
   * GET /api/video/medical-history/:historiaId
   */
  async getMedicalHistory(req: Request, res: Response): Promise<void> {
    try {
      const { historiaId } = req.params;

      if (!historiaId) {
        res.status(400).json({ error: 'historiaId is required' });
        return;
      }

      const hostname = req.hostname || (req.headers.host || '').split(':')[0];
      const tenant = await tenantService.getByHostname(hostname);
      const medicalHistory = await medicalHistoryService.getMedicalHistory(historiaId, tenant.id);

      if (!medicalHistory) {
        res.status(404).json({
          success: false,
          error: 'Medical history not found for this patient',
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: medicalHistory,
      });
    } catch (error) {
      console.error('Error fetching medical history:', error);
      res.status(500).json({
        error: 'Failed to fetch medical history',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Resumen de la historia post-incapacidad que subió el paciente (Daniel, 27-nov-2026).
   * GET /api/video/medical-history/:historiaId/resumen-postincapacidad
   */
  async getResumenPostincapacidad(req: Request, res: Response): Promise<void> {
    try {
      const { historiaId } = req.params;
      if (!historiaId) {
        res.status(400).json({ error: 'historiaId is required' });
        return;
      }
      const hostname = req.hostname || (req.headers.host || '').split(':')[0];
      const tenant = await tenantService.getByHostname(hostname);
      const data = await postincapacidadResumenService.getResumen(historiaId, tenant.id);
      res.status(200).json({ success: true, data });
    } catch (error) {
      console.error('Error fetching resumen postincapacidad:', error);
      res.status(500).json({
        error: 'Failed to fetch resumen postincapacidad',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Obtener historial de consultas anteriores de un paciente por numeroId (documento de identidad)
   * GET /api/video/medical-history/patient/:numeroId
   */
  async getPatientHistory(req: Request, res: Response): Promise<void> {
    try {
      const { numeroId } = req.params;

      if (!numeroId) {
        res.status(400).json({ error: 'numeroId is required' });
        return;
      }

      const hostname = req.hostname || (req.headers.host || '').split(':')[0];
      const tenant = await tenantService.getByHostname(hostname);
      const history = await medicalHistoryService.getPatientHistory(numeroId, tenant.id);

      res.status(200).json({
        success: true,
        data: history,
      });
    } catch (error) {
      console.error('Error fetching patient history:', error);
      res.status(500).json({
        error: 'Failed to fetch patient history',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Actualizar historia clínica de un paciente por _id
   * POST /api/video/medical-history
   */
  async updateMedicalHistory(req: Request, res: Response): Promise<void> {
    try {
      const payload = req.body;
      console.log('📥 [updateMedicalHistory] Payload recibido:', JSON.stringify(payload, null, 2));

      if (!payload.historiaId) {
        console.error('❌ [updateMedicalHistory] historiaId no encontrado en payload');
        res.status(400).json({ error: 'historiaId is required' });
        return;
      }

      const result = await medicalHistoryService.updateMedicalHistory(payload);

      if (result.success) {
        res.status(200).json({
          success: true,
          message: 'Medical history updated successfully',
        });
      } else {
        res.status(result.conflicto ? 409 : 500).json({
          success: false,
          error: result.error || 'Failed to update medical history',
        });
      }
    } catch (error) {
      console.error('Error updating medical history:', error);
      res.status(500).json({
        error: 'Failed to update medical history',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Generar sugerencias médicas con IA
   * POST /api/video/ai-suggestions
   * Body: { patientData: PatientData }
   */
  async generateAISuggestions(req: Request, res: Response): Promise<void> {
    try {
      const { patientData } = req.body;

      if (!patientData) {
        res.status(400).json({ error: 'patientData is required' });
        return;
      }

      const suggestions = await openaiService.generateMedicalRecommendations(patientData);

      res.status(200).json({
        success: true,
        data: {
          suggestions,
        },
      });
    } catch (error) {
      console.error('Error generating AI suggestions:', error);
      res.status(500).json({
        error: 'Failed to generate AI suggestions',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Transcribir el audio de una consulta y extraer campos clínicos con IA.
   * POST /api/video/transcribe-consulta/:historiaId
   *
   * Body: audio crudo (binario) grabado en el navegador del médico.
   *   El Content-Type indica el formato (audio/webm, audio/mp4, etc.).
   * Respuesta: { transcript, fields } — el frontend vuelca `fields` al
   *   formulario para que el médico los revise y guarde. NO autoguarda.
   */
  async transcribeConsulta(req: Request, res: Response): Promise<void> {
    try {
      const { historiaId } = req.params;
      if (!historiaId) {
        res.status(400).json({ error: 'historiaId is required' });
        return;
      }

      const audio = req.body as Buffer;
      if (!Buffer.isBuffer(audio) || audio.length === 0) {
        res.status(400).json({ error: 'audio is required (cuerpo binario vacío)' });
        return;
      }

      const contentType = (req.headers['content-type'] as string) || 'audio/webm';
      console.log(
        `🎙️  [transcribeConsulta] historia=${historiaId} bytes=${audio.length} type=${contentType}`
      );

      const result = await consultaTranscriptionService.transcribeAndExtract(audio, contentType);

      if (!result.transcript) {
        res.status(422).json({
          success: false,
          error: 'No se pudo transcribir el audio (transcripción vacía)',
        });
        return;
      }

      // Persistir el transcript (best-effort) para que el médico lo vea aunque
      // la IA no extraiga campos, y para poder diagnosticar después.
      await consultaTranscriptionService.saveTranscript(historiaId, result.transcript);

      res.status(200).json({ success: true, data: result });
    } catch (error) {
      console.error('Error transcribing consulta:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to transcribe consulta',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Obtener el link (presigned URL) de la grabación de una sala.
   * GET /api/video/recordings/:roomName
   * Devuelve 404 si no hay grabación o aún se está procesando la concatenación.
   */
  async getRecording(req: Request, res: Response): Promise<void> {
    try {
      const { roomName } = req.params;
      if (!roomName) {
        res.status(400).json({ error: 'roomName is required' });
        return;
      }

      const rec = await chimeRecordingService.getRecordingUrl(roomName);
      if (!rec) {
        res.status(404).json({ success: false, error: 'No hay grabación para esta sala' });
        return;
      }
      if (!rec.url) {
        // Existe el registro pero el MP4 aún no está listo (concatenación en curso).
        res.status(202).json({ success: false, status: rec.status, message: 'La grabación se está procesando' });
        return;
      }

      res.status(200).json({ success: true, data: rec });
    } catch (error) {
      console.error('Error fetching recording:', error);
      res.status(500).json({
        error: 'Failed to fetch recording',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Transcripción de la grabación de una sala (Amazon Transcribe).
   * GET /api/video/transcribe/:roomName  (protegido con token interno)
   *
   * Idempotente y por sondeo: la primera llamada arranca el job, las siguientes
   * informan el avance y, cuando termina, devuelven el transcript. Lo consume el
   * módulo de calidad de bsl-plataforma.
   *   200 { status:'completed', transcript }
   *   202 { status:'in_progress' | 'no_recording' }
   *   500 { status:'failed', reason }
   */
  async getTranscription(req: Request, res: Response): Promise<void> {
    try {
      const { roomName } = req.params;
      if (!roomName) {
        res.status(400).json({ error: 'roomName is required' });
        return;
      }
      const result = await transcribeService.getOrStartTranscription(roomName);
      if (result.status === 'completed') {
        res.status(200).json({ success: true, ...result });
      } else if (result.status === 'failed') {
        res.status(500).json({ success: false, ...result });
      } else {
        // in_progress | no_recording → seguir sondeando
        res.status(202).json({ success: false, ...result });
      }
    } catch (error) {
      console.error('Error transcribing:', error);
      res.status(500).json({
        status: 'failed',
        reason: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Obtener lista de pacientes actualmente conectados
   * GET /api/video/events/connected-patients?medicoCode=XXX
   */
  async getConnectedPatients(req: Request, res: Response): Promise<void> {
    try {
      const { medicoCode } = req.query;
      const connectedPatients = sessionTracker.getConnectedPatients(medicoCode as string | undefined);

      res.status(200).json({
        success: true,
        data: connectedPatients,
      });
    } catch (error) {
      console.error('Error fetching connected patients:', error);
      res.status(500).json({
        error: 'Failed to fetch connected patients',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
}

export default new VideoController();
