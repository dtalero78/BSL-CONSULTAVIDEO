import historiaClinicaPostgresService from './historia-clinica-postgres.service';
import postgresService from './postgres.service';
import { esMedicinaGeneral } from './medicina-general/validacion';
// whatsappService ya no se importa: el único envío de este servicio era el link
// del certificado al paciente, eliminado el 2026-10-14 (ver PASO 1.5).
import whapiService from './whapi.service';

interface AntecedentesPersonales {
  cirugiaOcular?: boolean;
  cirugiaProgramada?: boolean;
  condicionMedica?: boolean;
  dolorCabeza?: boolean;
  dolorEspalda?: boolean;
  embarazo?: boolean;
  enfermedadHigado?: boolean;
  enfermedadPulmonar?: boolean;
  fuma?: boolean;
  consumoLicor?: boolean;
  hernias?: boolean;
  hormigueos?: boolean;
  presionAlta?: boolean;
  problemasAzucar?: boolean;
  problemasCardiacos?: boolean;
  problemasSueno?: boolean;
  usaAnteojos?: boolean;
  usaLentesContacto?: boolean;
  varices?: boolean;
  hepatitis?: boolean;
  trastornoPsicologico?: boolean;
  sintomasPsicologicos?: boolean;
  diagnosticoCancer?: boolean;
  enfermedadesLaborales?: boolean;
  enfermedadOsteomuscular?: boolean;
  enfermedadAutoinmune?: boolean;
  ruidoJaqueca?: boolean;
}

interface AntecedentesFamiliares {
  hereditarias?: boolean;
  geneticas?: boolean;
  diabetes?: boolean;
  hipertension?: boolean;
  infartos?: boolean;
  cancer?: boolean;
  trastornos?: boolean;
  infecciosas?: boolean;
}

interface MedicalHistoryData {
  // Datos del paciente
  _id?: string;
  historiaId?: string; // Alias de _id para compatibilidad con frontend
  numeroId: string;
  primerNombre: string;
  segundoNombre?: string;
  primerApellido: string;
  segundoApellido?: string;
  celular: string;
  email?: string;
  fechaNacimiento?: Date;
  edad?: number;
  genero?: string;
  estadoCivil?: string;
  hijos?: string;
  ejercicio?: string;
  foto?: string;

  // Datos de la empresa
  codEmpresa?: string;
  cargo?: string;
  tipoExamen?: string;

  // Encuesta de salud
  encuestaSalud?: string;
  antecedentesFamiliares?: string;
  empresa1?: string;

  // Antecedentes médicos del formulario
  antecedentesPersonales?: AntecedentesPersonales;
  antecedentesFamiliaresDetalle?: AntecedentesFamiliares;

  // Campos médicos editables
  mdAntecedentes?: string;
  mdObsParaMiDocYa?: string;
  mdObservacionesCertificado?: string;
  mdRecomendacionesMedicasAdicionales?: string;
  mdConceptoFinal?: string;
  mdDx1?: string;
  mdDx2?: string;
  talla?: string;
  peso?: string;

  // Fechas y estado
  fechaAtencion?: Date;
  fechaConsulta?: Date;
  atendido?: string;
  medico?: string;
}

interface UpdateMedicalHistoryPayload {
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

  // Datos base del paciente. Solo se usan cuando la historia NO existe todavía
  // (consulta "suelta" creada por el ADMINISTRADOR): permiten crear el registro
  // al guardar. Para registros existentes se ignoran (los datos base ya están en BD).
  numeroId?: string;
  primerNombre?: string;
  segundoNombre?: string;
  primerApellido?: string;
  segundoApellido?: string;
  celular?: string;
  email?: string;
  empresa?: string;
  tipoExamen?: string;
  medico?: string;
}

interface PatientHistoryRecord {
  _id: string;
  numeroId: string;
  fechaConsulta: Date | null;
  fechaAtencion: Date | null;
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
  /** Consulta de medicina general (teleconsultas de MOK y otras): null si la orden es ocupacional. */
  medicinaGeneral: {
    motivo: string | null;
    enfermedadActual: string | null;
    antecedentes: string | null;
    examenFisico: string | null;
    diagnosticos: Array<{ codigo: string; descripcion?: string; tipo?: string }> | null;
    analisis: string | null;
    plan: string | null;
    recomendaciones: string | null;
    formula: Array<Record<string, unknown>> | null;
  } | null;
}

class MedicalHistoryService {
  /**
   * Obtiene la historia clínica de un paciente desde PostgreSQL
   */
  /**
   * Si el _id recibido apunta a un registro soft-deleted, intenta resolver
   * al _id vivo más reciente del mismo paciente (mismo numeroId + tenant).
   * Esto permite que un link de videoconsulta viejo (de orden borrada y
   * recreada) siga funcionando: el médico atiende contra el registro vivo
   * sin tener que regenerar el link.
   * Retorna el _id original si no está borrado, el _id vivo si hay redirect,
   * o null si está borrado y no hay reemplazo vivo.
   */
  private async resolveLiveHistoriaId(historiaId: string): Promise<string | null> {
    const deleted = await postgresService.query(
      'SELECT "numeroId", tenant_id, deleted_at FROM "HistoriaClinica" WHERE "_id" = $1 LIMIT 1',
      [historiaId]
    );
    if (!deleted || deleted.length === 0) return historiaId; // No existe en PG, devolver el id tal cual
    if (deleted[0].deleted_at === null) return historiaId; // Vivo, sin cambios

    const live = await postgresService.query(
      `SELECT "_id" FROM "HistoriaClinica"
       WHERE "numeroId" = $1 AND tenant_id = $2 AND deleted_at IS NULL
       ORDER BY "_createdDate" DESC LIMIT 1`,
      [deleted[0].numeroId, deleted[0].tenant_id]
    );
    if (live && live.length > 0) {
      console.warn(`♻️  Redirect ${historiaId} (borrado) → ${live[0]._id} (vivo, mismo paciente ${deleted[0].numeroId})`);
      return live[0]._id;
    }
    console.warn(`🗑️  ${historiaId} está borrado y no hay reemplazo vivo para numeroId=${deleted[0].numeroId}`);
    return null;
  }

  async getMedicalHistory(historiaId: string, tenantId?: string): Promise<MedicalHistoryData | null> {
    try {
      console.log(`📋 Obteniendo historia clínica para ID: ${historiaId}`);

      // Si el _id está borrado, resolver al _id vivo del mismo paciente
      const resolved = await this.resolveLiveHistoriaId(historiaId);
      if (resolved === null) return null;
      historiaId = resolved;

      // PASO 1: Intentar obtener de PostgreSQL con JOIN a formularios para datos demográficos y antecedentes
      const pgResult = await postgresService.query(
        `SELECT
          h.*,
          f.edad as f_edad,
          f.genero as f_genero,
          f.email as f_email,
          f.estado_civil as f_estado_civil,
          f.hijos as f_hijos,
          f.ejercicio as f_ejercicio,
          f.foto_url as f_foto,
          -- Antecedentes personales
          f.cirugia_ocular,
          f.cirugia_programada,
          f.condicion_medica,
          f.dolor_cabeza,
          f.dolor_espalda,
          f.embarazo,
          f.enfermedad_higado,
          f.enfermedad_pulmonar,
          f.fuma,
          f.consumo_licor,
          f.hernias,
          f.hormigueos,
          f.presion_alta,
          f.problemas_azucar,
          f.problemas_cardiacos,
          f.problemas_sueno,
          f.usa_anteojos,
          f.usa_lentes_contacto,
          f.varices,
          f.hepatitis,
          f.trastorno_psicologico,
          f.sintomas_psicologicos,
          f.diagnostico_cancer,
          f.enfermedades_laborales,
          f.enfermedad_osteomuscular,
          f.enfermedad_autoinmune,
          f.ruido_jaqueca,
          -- Antecedentes familiares
          f.familia_hereditarias,
          f.familia_geneticas,
          f.familia_diabetes,
          f.familia_hipertension,
          f.familia_infartos,
          f.familia_cancer,
          f.familia_trastornos,
          f.familia_infecciosas
        FROM "HistoriaClinica" h
        LEFT JOIN formularios f ON f.wix_id = h."_id" AND f.tenant_id = h.tenant_id
        WHERE h."_id" = $1
          AND h.deleted_at IS NULL
        ${tenantId ? 'AND h.tenant_id = $2' : ''}
        LIMIT 1`,
        tenantId ? [historiaId, tenantId] : [historiaId]
      );

      if (pgResult && pgResult.length > 0) {
        const row = pgResult[0];
        console.log(`✅ [PostgreSQL] Historia clínica encontrada para ${historiaId}`);
        const medicalData: any = {
          _id: row._id,
          historiaId: row._id, // Alias para compatibilidad con frontend
          tenant_id: row.tenant_id || 'bsl',
          numeroId: row.numeroId,
          primerNombre: row.primerNombre,
          segundoNombre: row.segundoNombre,
          primerApellido: row.primerApellido,
          segundoApellido: row.segundoApellido,
          celular: row.celular,
          // Datos demográficos desde formularios (con fallback a HistoriaClinica)
          email: row.f_email || row.email,
          edad: row.f_edad,
          genero: row.f_genero,
          estadoCivil: row.f_estado_civil,
          hijos: row.f_hijos?.toString(),
          ejercicio: row.f_ejercicio,
          foto: row.f_foto,
          // Datos de empresa
          codEmpresa: row.codEmpresa,
          cargo: row.cargo,
          tipoExamen: row.tipoExamen,
          // Antecedentes personales (de formularios)
          antecedentesPersonales: {
            cirugiaOcular: row.cirugia_ocular === true || row.cirugia_ocular === 'true' || row.cirugia_ocular === 'Sí' || row.cirugia_ocular === 'SI',
            cirugiaProgramada: row.cirugia_programada === true || row.cirugia_programada === 'true' || row.cirugia_programada === 'Sí' || row.cirugia_programada === 'SI',
            condicionMedica: row.condicion_medica === true || row.condicion_medica === 'true' || row.condicion_medica === 'Sí' || row.condicion_medica === 'SI',
            dolorCabeza: row.dolor_cabeza === true || row.dolor_cabeza === 'true' || row.dolor_cabeza === 'Sí' || row.dolor_cabeza === 'SI',
            dolorEspalda: row.dolor_espalda === true || row.dolor_espalda === 'true' || row.dolor_espalda === 'Sí' || row.dolor_espalda === 'SI',
            embarazo: row.embarazo === true || row.embarazo === 'true' || row.embarazo === 'Sí' || row.embarazo === 'SI',
            enfermedadHigado: row.enfermedad_higado === true || row.enfermedad_higado === 'true' || row.enfermedad_higado === 'Sí' || row.enfermedad_higado === 'SI',
            enfermedadPulmonar: row.enfermedad_pulmonar === true || row.enfermedad_pulmonar === 'true' || row.enfermedad_pulmonar === 'Sí' || row.enfermedad_pulmonar === 'SI',
            fuma: row.fuma === true || row.fuma === 'true' || row.fuma === 'Sí' || row.fuma === 'SI',
            consumoLicor: row.consumo_licor === true || row.consumo_licor === 'true' || row.consumo_licor === 'Sí' || row.consumo_licor === 'SI',
            hernias: row.hernias === true || row.hernias === 'true' || row.hernias === 'Sí' || row.hernias === 'SI',
            hormigueos: row.hormigueos === true || row.hormigueos === 'true' || row.hormigueos === 'Sí' || row.hormigueos === 'SI',
            presionAlta: row.presion_alta === true || row.presion_alta === 'true' || row.presion_alta === 'Sí' || row.presion_alta === 'SI',
            problemasAzucar: row.problemas_azucar === true || row.problemas_azucar === 'true' || row.problemas_azucar === 'Sí' || row.problemas_azucar === 'SI',
            problemasCardiacos: row.problemas_cardiacos === true || row.problemas_cardiacos === 'true' || row.problemas_cardiacos === 'Sí' || row.problemas_cardiacos === 'SI',
            problemasSueno: row.problemas_sueno === true || row.problemas_sueno === 'true' || row.problemas_sueno === 'Sí' || row.problemas_sueno === 'SI',
            usaAnteojos: row.usa_anteojos === true || row.usa_anteojos === 'true' || row.usa_anteojos === 'Sí' || row.usa_anteojos === 'SI',
            usaLentesContacto: row.usa_lentes_contacto === true || row.usa_lentes_contacto === 'true' || row.usa_lentes_contacto === 'Sí' || row.usa_lentes_contacto === 'SI',
            varices: row.varices === true || row.varices === 'true' || row.varices === 'Sí' || row.varices === 'SI',
            hepatitis: row.hepatitis === true || row.hepatitis === 'true' || row.hepatitis === 'Sí' || row.hepatitis === 'SI',
            trastornoPsicologico: row.trastorno_psicologico === true || row.trastorno_psicologico === 'true' || row.trastorno_psicologico === 'Sí' || row.trastorno_psicologico === 'SI',
            sintomasPsicologicos: row.sintomas_psicologicos === true || row.sintomas_psicologicos === 'true' || row.sintomas_psicologicos === 'Sí' || row.sintomas_psicologicos === 'SI',
            diagnosticoCancer: row.diagnostico_cancer === true || row.diagnostico_cancer === 'true' || row.diagnostico_cancer === 'Sí' || row.diagnostico_cancer === 'SI',
            enfermedadesLaborales: row.enfermedades_laborales === true || row.enfermedades_laborales === 'true' || row.enfermedades_laborales === 'Sí' || row.enfermedades_laborales === 'SI',
            enfermedadOsteomuscular: row.enfermedad_osteomuscular === true || row.enfermedad_osteomuscular === 'true' || row.enfermedad_osteomuscular === 'Sí' || row.enfermedad_osteomuscular === 'SI',
            enfermedadAutoinmune: row.enfermedad_autoinmune === true || row.enfermedad_autoinmune === 'true' || row.enfermedad_autoinmune === 'Sí' || row.enfermedad_autoinmune === 'SI',
            ruidoJaqueca: row.ruido_jaqueca === true || row.ruido_jaqueca === 'true' || row.ruido_jaqueca === 'Sí' || row.ruido_jaqueca === 'SI',
          },
          // Antecedentes familiares (de formularios)
          antecedentesFamiliaresDetalle: {
            hereditarias: row.familia_hereditarias === true || row.familia_hereditarias === 'true' || row.familia_hereditarias === 'Sí' || row.familia_hereditarias === 'SI',
            geneticas: row.familia_geneticas === true || row.familia_geneticas === 'true' || row.familia_geneticas === 'Sí' || row.familia_geneticas === 'SI',
            diabetes: row.familia_diabetes === true || row.familia_diabetes === 'true' || row.familia_diabetes === 'Sí' || row.familia_diabetes === 'SI',
            hipertension: row.familia_hipertension === true || row.familia_hipertension === 'true' || row.familia_hipertension === 'Sí' || row.familia_hipertension === 'SI',
            infartos: row.familia_infartos === true || row.familia_infartos === 'true' || row.familia_infartos === 'Sí' || row.familia_infartos === 'SI',
            cancer: row.familia_cancer === true || row.familia_cancer === 'true' || row.familia_cancer === 'Sí' || row.familia_cancer === 'SI',
            trastornos: row.familia_trastornos === true || row.familia_trastornos === 'true' || row.familia_trastornos === 'Sí' || row.familia_trastornos === 'SI',
            infecciosas: row.familia_infecciosas === true || row.familia_infecciosas === 'true' || row.familia_infecciosas === 'Sí' || row.familia_infecciosas === 'SI',
          },
          // Campos médicos
          mdAntecedentes: row.mdAntecedentes,
          mdObsParaMiDocYa: row.mdObsParaMiDocYa,
          mdObservacionesCertificado: row.mdObservacionesCertificado,
          mdRecomendacionesMedicasAdicionales: row.mdRecomendacionesMedicasAdicionales,
          mdConceptoFinal: row.mdConceptoFinal,
          mdDx1: row.mdDx1,
          mdDx2: row.mdDx2,
          talla: row.talla,
          peso: row.peso,
          transcriptionText: row.transcription_text,
          fechaAtencion: row.fechaAtencion,
          fechaConsulta: row.fechaConsulta,
          atendido: row.atendido,
          medico: row.medico,
        };

        // Obtener resultados de voximetría virtual si existen
        try {
          const voxResult = await postgresService.query(
            `SELECT f0_mean, f0_min, f0_max, jitter_percent, shimmer_percent,
                    hnr_db, intensidad_mean_db, tiempo_maximo_fonacion_s,
                    concepto, interpretacion, recomendaciones, created_at
             FROM voximetrias_virtual WHERE orden_id = $1`,
            [historiaId]
          );
          if (voxResult && voxResult.length > 0) {
            medicalData.voximetria = voxResult[0];
          }
        } catch (voxErr: any) {
          console.warn('⚠️  Error obteniendo voximetría (tabla puede no existir):', voxErr.message);
        }

        return medicalData as MedicalHistoryData;
      }

      console.warn(`⚠️  No se encontró historia clínica para ${historiaId}`);
      return null;
    } catch (error: any) {
      console.error('❌ Error obteniendo historia clínica:', error.message);
      throw new Error('Error al obtener historia clínica del paciente');
    }
  }

  /**
   * Actualiza la historia clínica en PostgreSQL
   */
  /**
   * Obtiene el historial de consultas anteriores de un paciente por su numeroId (documento de identidad)
   * Retorna todas las consultas completadas (atendido = 'ATENDIDO') ordenadas por fecha descendente
   */
  /**
   * Consultas anteriores de una cédula. El detalle de medicina general (motivo, examen, fórmula…) solo
   * va con `incluirMedicinaGeneral`, que usa la ruta del panel de medicina general después de
   * verificar que quien pide es el médico asignado; la ruta abierta por cédula no lo entrega.
   */
  async getPatientHistory(numeroId: string, tenantId: string = 'bsl', incluirMedicinaGeneral = false): Promise<PatientHistoryRecord[]> {
    try {
      console.log(`📋 Obteniendo historial de consultas para paciente: ${numeroId}`);

      const pgResult = await postgresService.query(
        `SELECT
          h."_id",
          h."numeroId",
          h."fechaConsulta",
          h."fechaAtencion",
          h."medico",
          h."mdDx1",
          h."mdDx2",
          h."mdConceptoFinal",
          h."mdAntecedentes",
          h."mdObsParaMiDocYa",
          h."mdObservacionesCertificado",
          h."mdRecomendacionesMedicasAdicionales",
          h."tipoExamen",
          h."talla",
          h."peso",
          h."atendido",
          -- Historia única por persona (Daniel, 17-dic-2026): las consultas de medicina general
          -- (teleconsultas de MOK) se ven junto con los exámenes ocupacionales.
          m.cerrada_at IS NOT NULL AS es_medicina_general,
          m.motivo_consulta, m.enfermedad_actual, m.antecedentes AS mg_antecedentes, m.examen_fisico,
          m.diagnosticos, m.analisis, m.plan_manejo, m.recomendaciones, m.formula
        FROM "HistoriaClinica" h
        LEFT JOIN consultas_medicina_general m
          ON m.tenant_id = h.tenant_id AND m.orden_id = h."_id" AND m.cerrada_at IS NOT NULL
        WHERE h."numeroId" = $1
          AND h."atendido" = 'ATENDIDO'
          AND h."fechaConsulta" IS NOT NULL
          AND h.tenant_id = $2
          AND h.deleted_at IS NULL
        ORDER BY h."fechaConsulta" DESC
        LIMIT 20`,
        [numeroId, tenantId]
      );

      if (!pgResult || pgResult.length === 0) {
        console.log(`ℹ️  No se encontraron consultas anteriores para ${numeroId}`);
        return [];
      }

      console.log(`✅ Se encontraron ${pgResult.length} consultas anteriores para ${numeroId}`);

      return pgResult.map((row: any) => ({
        _id: row._id,
        numeroId: row.numeroId,
        fechaConsulta: row.fechaConsulta,
        fechaAtencion: row.fechaAtencion,
        medico: row.medico,
        mdDx1: row.mdDx1,
        mdDx2: row.mdDx2,
        mdConceptoFinal: row.mdConceptoFinal,
        mdAntecedentes: row.mdAntecedentes,
        mdObsParaMiDocYa: row.mdObsParaMiDocYa,
        mdObservacionesCertificado: row.mdObservacionesCertificado,
        mdRecomendacionesMedicasAdicionales: row.mdRecomendacionesMedicasAdicionales,
        tipoExamen: row.tipoExamen,
        talla: row.talla,
        peso: row.peso,
        atendido: row.atendido,
        medicinaGeneral: incluirMedicinaGeneral && row.es_medicina_general
          ? {
              motivo: row.motivo_consulta,
              enfermedadActual: row.enfermedad_actual,
              antecedentes: row.mg_antecedentes,
              examenFisico: row.examen_fisico,
              diagnosticos: row.diagnosticos,
              analisis: row.analisis,
              plan: row.plan_manejo,
              recomendaciones: row.recomendaciones,
              formula: row.formula,
            }
          : null,
      })) as PatientHistoryRecord[];
    } catch (error: any) {
      console.error('❌ Error obteniendo historial del paciente:', error.message);
      throw new Error('Error al obtener historial de consultas del paciente');
    }
  }

  async updateMedicalHistory(payload: UpdateMedicalHistoryPayload): Promise<{ success: boolean; error?: string; conflicto?: boolean }> {
    try {
      console.log(`💾 Actualizando historia clínica para ID: ${payload.historiaId}`);

      if (!payload.mdConceptoFinal) {
        return { success: false, error: 'El campo Concepto Final es obligatorio' };
      }

      // Si el _id está borrado, resolver al _id vivo del mismo paciente (link viejo → orden actual)
      const resolved = await this.resolveLiveHistoriaId(payload.historiaId);
      if (resolved === null) {
        return { success: false, error: 'No se encontró historia clínica activa para este paciente' };
      }
      if (resolved !== payload.historiaId) {
        console.log(`♻️  updateMedicalHistory: redirigiendo ${payload.historiaId} → ${resolved}`);
        payload.historiaId = resolved;
      }

      // PASO 0: Obtener datos base del paciente
      let historiaBase = await this.getMedicalHistory(payload.historiaId);

      if (!historiaBase) {
        // Consulta "suelta": la historia clínica aún NO existe en la base de datos.
        // Si el frontend envió los datos base del paciente (creación diferida desde
        // el botón "Crear sala"), la creamos ahora al guardar. Para el flujo normal
        // (sin datos base) se mantiene el error de siempre.
        if (payload.primerNombre && payload.celular) {
          console.log(`🆕 [Suelta] Historia ${payload.historiaId} no existe; se creará con los datos base del payload`);
          historiaBase = {
            _id: payload.historiaId,
            historiaId: payload.historiaId,
            numeroId: payload.numeroId || payload.celular,
            primerNombre: payload.primerNombre,
            segundoNombre: payload.segundoNombre,
            primerApellido: payload.primerApellido || '',
            segundoApellido: payload.segundoApellido,
            celular: payload.celular,
            email: payload.email,
            codEmpresa: payload.empresa,
            tipoExamen: payload.tipoExamen || 'VIDEOCONSULTA',
            medico: payload.medico,
            fechaAtencion: new Date(),
          } as MedicalHistoryData;
        } else {
          return { success: false, error: 'No se encontró historia clínica' };
        }
      }

      // Una orden de medicina general se guarda y firma solo por /api/video/medicina-general, con el
      // PIN del médico. Esta ruta (la ocupacional, sin sesión) no la puede tocar: la marcaría
      // ATENDIDO sin consulta firmada y sin auditoría.
      if (esMedicinaGeneral(historiaBase.tipoExamen) || esMedicinaGeneral(payload.tipoExamen)) {
        return { success: false, conflicto: true, error: 'Esta orden es de medicina general: se guarda desde su propio panel, con el PIN del médico' };
      }

      // PASO 1: Guardar en PostgreSQL PRIMERO (fuente principal - OBLIGATORIO)
      console.log(`💾 [PostgreSQL] Guardando historia clínica ${payload.historiaId}...`);

      const pgSuccess = await historiaClinicaPostgresService.upsert({
        _id: payload.historiaId,
        // Datos base del paciente (no cambian)
        numeroId: historiaBase.numeroId,
        primerNombre: historiaBase.primerNombre,
        segundoNombre: historiaBase.segundoNombre,
        primerApellido: historiaBase.primerApellido,
        segundoApellido: historiaBase.segundoApellido,
        celular: historiaBase.celular,
        email: historiaBase.email,
        codEmpresa: historiaBase.codEmpresa,
        tipoExamen: historiaBase.tipoExamen,
        fechaAtencion: historiaBase.fechaAtencion,
        medico: historiaBase.medico,

        // Datos médicos ingresados por el doctor (del payload)
        mdAntecedentes: payload.mdAntecedentes,
        mdObsParaMiDocYa: payload.mdObsParaMiDocYa,
        mdObservacionesCertificado: payload.mdObservacionesCertificado,
        mdRecomendacionesMedicasAdicionales: payload.mdRecomendacionesMedicasAdicionales,
        mdConceptoFinal: payload.mdConceptoFinal,
        mdDx1: payload.mdDx1,
        mdDx2: payload.mdDx2,
        talla: payload.talla,
        peso: payload.peso,
        cargo: payload.cargo,

        // fechaConsulta = null → el upsert la setea con NOW() de Postgres
        // (evita problemas de zona horaria del server Node al serializar Date)
        fechaConsulta: undefined,
        atendido: 'ATENDIDO',
      });

      if (!pgSuccess) {
        console.error(`❌ [PostgreSQL] Error guardando historia clínica ${payload.historiaId}`);
        return { success: false, error: 'Error guardando en PostgreSQL' };
      }

      console.log(`✅ [PostgreSQL] Historia clínica guardada exitosamente para ${payload.historiaId}`);

      // PASO 1.5 — ELIMINADO EL 2026-10-14 POR DECISIÓN DE DANIEL.
      //
      // Acá se le mandaba al paciente (PARTICULAR y SANITHELP-JJ) un WhatsApp al
      // cerrar la atención: plantilla con el link al certificado y, si la plantilla
      // fallaba, un free-text con el texto "Tu certificado médico ya está listo.
      // Puedes descargarlo en el siguiente enlace" + URL de bsl-utilidades.
      //
      // ⛔ ESE MENSAJE NO SE PUEDE ENVIAR NUNCA. No lo reintroduzcas: ni la
      // plantilla, ni el free-text, ni una variante con otro texto que lleve el
      // link de descarga. El equivalente en BSL-PLATAFORMA2 también se cortó
      // (src/services/certificado-listo.js quedó sin callers).
      //
      // La columna "certificadoWaEnviado" se deja de escribir; se conserva en la
      // tabla por histórico. El bloque original quedó en el commit que lo eliminó.

      // PASO 2: Enviar alerta WhatsApp para OMEGA con concepto crítico
      this.sendOmegaAlertIfNeeded(historiaBase, payload);

      // PASO 3: Avisar al equipo de SOFTSERVE cuando el médico cierra la HC (PENDIENTE → ATENDIDO)
      this.sendSoftserveNotificationIfNeeded(historiaBase, payload);

      return { success: true };
    } catch (error: any) {
      console.error('❌ Error actualizando historia clínica:', error.message);
      return {
        success: false,
        error: error.message || 'Error al actualizar historia clínica'
      };
    }
  }

  /**
   * Envía alerta WhatsApp cuando un paciente OMEGA tiene concepto NO APTO, APLAZADO o APTO CON RECOMENDACIONES
   */
  private async sendOmegaAlertIfNeeded(
    historiaBase: MedicalHistoryData,
    payload: UpdateMedicalHistoryPayload
  ): Promise<void> {
    try {
      const conceptosAlerta = ['NO APTO', 'APLAZADO', 'APTO CON RECOMENDACIONES'];

      if (
        historiaBase.codEmpresa?.toUpperCase() !== 'OMEGA' ||
        !payload.mdConceptoFinal ||
        !conceptosAlerta.includes(payload.mdConceptoFinal.toUpperCase())
      ) {
        return;
      }

      const nombrePaciente = [
        historiaBase.primerNombre,
        historiaBase.segundoNombre,
        historiaBase.primerApellido,
        historiaBase.segundoApellido,
      ].filter(Boolean).join(' ');

      let mensaje = `🚨 *ALERTA CONCEPTO MÉDICO - OMEGA*\n\n`;
      mensaje += `*Paciente:* ${nombrePaciente}\n`;
      mensaje += `*Documento:* ${historiaBase.numeroId}\n`;
      mensaje += `*Cargo:* ${payload.cargo || historiaBase.cargo || 'No especificado'}\n`;
      mensaje += `*Concepto Final:* ${payload.mdConceptoFinal}\n`;

      if (payload.mdRecomendacionesMedicasAdicionales) {
        mensaje += `\n*Recomendaciones Médicas:*\n${payload.mdRecomendacionesMedicasAdicionales}\n`;
      }

      if (payload.mdObsParaMiDocYa) {
        mensaje += `\n*Observaciones para la empresa:*\n${payload.mdObsParaMiDocYa}\n`;
      }

      const baseUrl = process.env.APP_URL || 'https://medico-bsl.com';
      const approveUrl = `${baseUrl}/api/medical-panel/approve/${payload.historiaId}/APROBADO`;
      const rejectUrl = `${baseUrl}/api/medical-panel/approve/${payload.historiaId}/NO%20APROBADO`;

      mensaje += `\n---\n`;
      mensaje += `✅ *Aprobar:* ${approveUrl}\n`;
      mensaje += `❌ *No Aprobar:* ${rejectUrl}\n`;

      const telefonos = ['573008021701', '573166939639', '573202543077'];

      console.log(`🚨 Enviando alerta OMEGA para ${nombrePaciente} - Concepto: ${payload.mdConceptoFinal}`);

      const resultados = await Promise.allSettled(
        telefonos.map(telefono => whapiService.sendTextMessage(telefono, mensaje))
      );

      resultados.forEach((resultado, i) => {
        if (resultado.status === 'fulfilled' && resultado.value.success) {
          console.log(`✅ Alerta OMEGA enviada a ${telefonos[i]}`);
        } else {
          const error = resultado.status === 'rejected' ? resultado.reason : resultado.value.error;
          console.error(`❌ Error enviando alerta OMEGA a ${telefonos[i]}:`, error);
        }
      });
    } catch (error: any) {
      // No bloquear el guardado si falla el envío de alertas
      console.error('❌ Error enviando alerta OMEGA por WhatsApp:', error.message);
    }
  }

  /**
   * Avisa al equipo de SOFTSERVE (para que revisen y aprueben el certificado) cuando un
   * médico CIERRA una historia clínica de SOFTSERVE.
   *
   * Existía en main (DigitalOcean) desde sep-2026, pero esta rama de AWS salió de main en
   * jul-2026 y nunca lo tuvo: desde que la consulta por video corre en AWS no le llegaba a
   * nadie. Se trae el 30-nov-2026 (Daniel: solo de ahora en adelante, sin reenviar viejos).
   *
   * Va al equipo de la empresa, no al paciente: no es el "certificado listo" prohibido del
   * PASO 1.5.
   */
  private async sendSoftserveNotificationIfNeeded(
    historiaBase: MedicalHistoryData,
    payload: UpdateMedicalHistoryPayload
  ): Promise<void> {
    try {
      // Solo SOFTSERVE, y solo en la transición real a ATENDIDO: historiaBase se leyó antes
      // del upsert, así que si ya estaba ATENDIDO es un re-guardado y no se repite el aviso.
      if (
        historiaBase.codEmpresa?.toUpperCase() !== 'SOFTSERVE' ||
        historiaBase.atendido === 'ATENDIDO'
      ) {
        return;
      }

      const nombrePaciente = [
        historiaBase.primerNombre,
        historiaBase.segundoNombre,
        historiaBase.primerApellido,
        historiaBase.segundoApellido,
      ].filter(Boolean).join(' ');

      const certificadoUrl = `https://bsl-utilidades-yp78a.ondigitalocean.app/generar-certificado-desde-wix/${payload.historiaId}`;

      let mensaje = `✅ *HISTORIA CLÍNICA CERRADA - SOFTSERVE*\n\n`;
      mensaje += `*Paciente:* ${nombrePaciente}\n`;
      mensaje += `*Documento:* ${historiaBase.numeroId}\n`;
      mensaje += `*Cargo:* ${payload.cargo || historiaBase.cargo || 'No especificado'}\n`;
      mensaje += `*Tipo de examen:* ${historiaBase.tipoExamen || 'No especificado'}\n`;
      mensaje += `*Concepto Final:* ${payload.mdConceptoFinal || 'No especificado'}\n`;
      mensaje += `\n*Certificado:*\n${certificadoUrl}\n`;

      // Daniel, 30-nov-2026: 314 888 7169 y 320 721 3743.
      const telefonos = ['573148887169', '573207213743'];

      console.log(`📋 Notificando cierre de HC SOFTSERVE para ${nombrePaciente}`);

      const resultados = await Promise.allSettled(
        telefonos.map(telefono => whapiService.sendTextMessage(telefono, mensaje))
      );

      resultados.forEach((resultado, i) => {
        if (resultado.status === 'fulfilled' && resultado.value.success) {
          console.log(`✅ Notificación SOFTSERVE enviada a ${telefonos[i]}`);
        } else {
          const error = resultado.status === 'rejected' ? resultado.reason : resultado.value.error;
          console.error(`❌ Error enviando notificación SOFTSERVE a ${telefonos[i]}:`, error);
        }
      });
    } catch (error: any) {
      // No bloquear el guardado si falla el envío
      console.error('❌ Error enviando notificación SOFTSERVE por WhatsApp:', error.message);
    }
  }
}

export default new MedicalHistoryService();
