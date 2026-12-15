// ============================================================================
// Pupilometría que el médico pide durante la videoconsulta (Daniel, 15-dic-2026).
//
// El celular del paciente corre el estudio de pupilas del asistente virtual
// (ASISTENTE-MEDICO-BSL, `examenPupilas` en static/js/ojos.js), el resultado le
// llega al médico por el socket de la sala y el navegador del MÉDICO lo guarda aquí,
// en "HistoriaClinica"."pruebaPupilas" (migración 0031 de BSL-PLATAFORMA2). Va aparte
// de "pruebaOjos" para no pisar la prueba completa del asistente.
//
//   - Lo guarda solo el médico asignado a la orden (X-Medico, 403 si es otro).
//   - El resultado viene del celular del paciente: se reconstruye campo por campo con
//     topes de tamaño; nada de lo que mande pasa tal cual a la base.
//   - La fecha y el médico los pone el servidor, no el cliente.
//   - Toda query filtra tenant_id y deleted_at IS NULL. Queda en audit_log.
// ============================================================================

import type { PoolClient } from 'pg';
import postgresService from './postgres.service';
import { ipValida, normalizarAlias } from './medicina-general/sesion';
import { ErrorHttp } from './medicina-general.service';

type ObtenerCliente = () => Promise<PoolClient | null>;

export interface FilaPupilometria {
  label?: string;
  od?: string;
  oi?: string;
  value?: string;
  reading?: string;
  exp: boolean;
}

export interface SeccionPupilometria {
  title?: string;
  note?: string;
  rows: FilaPupilometria[];
  flags: Array<['ok' | 'warn', string]>;
}

export interface PruebaPupilas {
  realizado: boolean;
  motivo?: string;
  fecha: string;
  camara?: string;
  duracion_s?: number;
  secciones: SeccionPupilometria[];
  medico: string;
  origen: 'teleconsulta';
}

const MAX_SECCIONES = 3;
const MAX_FILAS = 12;
const MAX_BANDERAS = 10;

function texto(v: unknown, max: number): string | undefined {
  if (v == null) return undefined;
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).trim();
  return s ? s.slice(0, max) : undefined;
}

/**
 * Reconstruye el resultado que mandó el celular del paciente con solo lo que la historia clínica
 * pinta (mismo formato que limpiarSeccion en ojos.js). 400 si no tiene la forma mínima.
 */
export function limpiarPupilometria(entrada: unknown, medico: string, ahora = new Date()): PruebaPupilas {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
    throw new ErrorHttp(400, 'Falta el resultado de la pupilometría', 'resultado');
  }
  const e = entrada as Record<string, unknown>;
  if (typeof e.realizado !== 'boolean') {
    throw new ErrorHttp(400, 'El resultado no dice si la prueba se hizo', 'resultado.realizado');
  }
  const prueba: PruebaPupilas = {
    realizado: e.realizado,
    fecha: ahora.toISOString(),
    secciones: [],
    medico,
    origen: 'teleconsulta',
  };
  if (!e.realizado) {
    prueba.motivo = texto(e.motivo, 300) ?? 'Sin motivo registrado';
    return prueba;
  }
  const camara = texto(e.camara, 20);
  if (camara && /^\d{1,5}x\d{1,5}$/.test(camara)) prueba.camara = camara;
  if (typeof e.duracion_s === 'number' && Number.isFinite(e.duracion_s) && e.duracion_s >= 0 && e.duracion_s <= 3600) {
    prueba.duracion_s = Math.round(e.duracion_s);
  }
  const secciones = Array.isArray(e.secciones) ? e.secciones.slice(0, MAX_SECCIONES) : [];
  for (const s of secciones) {
    if (!s || typeof s !== 'object') continue;
    const sec = s as Record<string, unknown>;
    const filas = Array.isArray(sec.rows) ? sec.rows.slice(0, MAX_FILAS) : [];
    const banderas = Array.isArray(sec.flags) ? sec.flags.slice(0, MAX_BANDERAS) : [];
    prueba.secciones.push({
      title: texto(sec.title, 100),
      note: texto(sec.note, 500),
      rows: filas
        .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object' && !Array.isArray(f))
        .map((f) => ({
          label: texto(f.label, 120),
          od: texto(f.od, 40),
          oi: texto(f.oi, 40),
          value: texto(f.value, 40),
          reading: texto(f.reading, 300),
          exp: f.exp === true,
        })),
      flags: banderas
        .filter((b): b is unknown[] => Array.isArray(b) && b.length >= 2)
        .map((b) => [b[0] === 'ok' ? 'ok' : 'warn', texto(b[1], 300) ?? ''] as ['ok' | 'warn', string])
        .filter(([, msg]) => msg !== ''),
    });
  }
  // Sin una sola cifra medida (no se vio la cara, o la pupila no se pudo leer) cuenta como no
  // realizada: así la regla de abajo no deja que pise una anterior que sí se midió.
  // fmt() del escáner pinta un dato faltante como "—" (con unidad: "— %", "— ms") o "NaN"
  const sinDato = (v?: string) => v === undefined || /^(—|-|NaN)?\s*(%|ms)?$/i.test(v.trim());
  const conCifras = prueba.secciones.filter((sec) => sec.rows.some((f) => !sinDato(f.od) || !sinDato(f.oi) || !sinDato(f.value)));
  if (conCifras.length === 0) {
    return {
      realizado: false,
      motivo: 'No se pudo medir la pupila: no se detectó bien el rostro o los ojos del paciente.',
      fecha: prueba.fecha,
      secciones: [],
      medico,
      origen: 'teleconsulta',
    };
  }
  prueba.secciones = conCifras;
  return prueba;
}

export interface MetaPeticion {
  endpoint?: string | null;
  metodo?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export class PupilometriaService {
  constructor(private readonly obtenerCliente: ObtenerCliente) {}

  /** Guarda (o reemplaza) la pupilometría de la orden. 404 sin orden, 403 si es de otro médico. */
  async guardar(historiaId: string, tenantId: string, medicoSesion: string, entrada: unknown, meta: MetaPeticion = {}) {
    if (!historiaId || historiaId.length > 100) throw new ErrorHttp(400, 'Orden inválida');
    const prueba = limpiarPupilometria(entrada, medicoSesion);
    const cliente = await this.obtenerCliente();
    if (!cliente) throw new ErrorHttp(500, 'No hay conexión con la base de datos');
    try {
      await cliente.query('BEGIN');
      try {
        const orden = await cliente.query(
          `SELECT medico, ("pruebaPupilas"->>'realizado') = 'true' AS ya_hecha FROM "HistoriaClinica"
            WHERE "_id" = $1 AND tenant_id = $2 AND deleted_at IS NULL
            FOR UPDATE`,
          [historiaId, tenantId]
        );
        if (orden.rowCount !== 1) throw new ErrorHttp(404, 'No se encontró la orden');
        const medicoOrden = normalizarAlias(orden.rows[0].medico);
        if (!medicoSesion || medicoOrden !== normalizarAlias(medicoSesion)) {
          throw new ErrorHttp(403, 'Esta consulta está asignada a otro médico');
        }
        // Una no realizada nunca pisa una hecha (igual que la prueba de ojos del asistente)
        if (!prueba.realizado && orden.rows[0].ya_hecha) {
          await cliente.query('ROLLBACK');
          return { guardada: false, conservada: true, realizado: false, motivo: prueba.motivo, fecha: prueba.fecha };
        }
        await cliente.query(
          `UPDATE "HistoriaClinica"
              SET "pruebaPupilas" = $3::jsonb, "_updatedDate" = NOW()
            WHERE "_id" = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
          [historiaId, tenantId, JSON.stringify(prueba)]
        );
        // Auditoría: solo hechos, no las cifras.
        await cliente.query(
          `INSERT INTO audit_log (tenant_id, usuario_email, accion, tabla, registro_id, datos_nuevos, endpoint, metodo, ip_address, user_agent)
           VALUES ($1, $2, 'UPDATE', 'HistoriaClinica', $3, $4::jsonb, $5, $6, $7, $8)`,
          [
            tenantId,
            medicoSesion.slice(0, 200),
            historiaId,
            JSON.stringify({ pruebaPupilas: { realizado: prueba.realizado, origen: prueba.origen } }),
            meta.endpoint ? meta.endpoint.slice(0, 300) : null,
            meta.metodo ? meta.metodo.slice(0, 10) : null,
            ipValida(meta.ip ?? null),
            meta.userAgent ? String(meta.userAgent).slice(0, 500) : null,
          ]
        );
        await cliente.query('COMMIT');
      } catch (error) {
        await cliente.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    } finally {
      cliente.release();
    }
    return { guardada: true, conservada: false, realizado: prueba.realizado, motivo: prueba.motivo, fecha: prueba.fecha };
  }
}

export default new PupilometriaService(() => postgresService.getClient());
