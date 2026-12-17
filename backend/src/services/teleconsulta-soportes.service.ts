// Documentos que subió el paciente de una teleconsulta de aliado (MOK) antes de su consulta.
// Los guarda BSL-PLATAFORMA2 en Spaces privado; esta app no tiene llave de Spaces, así que se los
// pide a la plataforma con el token interno que ya comparten (X-Internal-Token = INTERNAL_API_TOKEN
// aquí, CONSULTAVIDEO_INTERNAL_TOKEN allá). Ver docs/modulos/teleconsulta-aliados.md de PLATAFORMA2,
// «Documentos que sube el paciente». Daniel, 17-dic-2026.
import axios from 'axios';

const BASE = (process.env.BSL_PLATAFORMA_URL || 'https://bsl-plataforma.com').replace(/\/+$/, '');
const RUTA = '/api/interno/teleconsulta-soportes';

export interface SoporteTeleconsulta {
  id: number;
  nombre_archivo: string;
  mime_type: string;
  bytes: number;
  creado_at: string;
}

function cabeceras(medico: string, tenantId: string) {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) throw new Error('INTERNAL_API_TOKEN no configurado');
  // X-Tenant-Id: la plataforma resuelve la IPS por esta cabecera (si no, por su hostname = bsl).
  return { 'X-Internal-Token': token, 'X-Medico': medico, 'X-Tenant-Id': tenantId };
}

/** Solo las órdenes de teleconsulta de aliado tienen documentos del paciente. */
export const esOrdenDeAliado = (historiaId: string): boolean => /^tco_[A-Za-z0-9_-]{6,60}$/.test(historiaId);

export async function listarSoportes(historiaId: string, medico: string, tenantId: string): Promise<SoporteTeleconsulta[]> {
  if (!esOrdenDeAliado(historiaId)) return [];
  const r = await axios.get(`${BASE}${RUTA}/${encodeURIComponent(historiaId)}`, { headers: cabeceras(medico, tenantId), timeout: 15000 });
  return Array.isArray(r.data?.data) ? r.data.data : [];
}

export async function leerSoporte(historiaId: string, id: number, medico: string, tenantId: string): Promise<{ mime: string; buffer: Buffer } | null> {
  if (!esOrdenDeAliado(historiaId) || !Number.isInteger(id) || id <= 0) return null;
  const r = await axios.get(`${BASE}${RUTA}/${encodeURIComponent(historiaId)}/${id}`, {
    headers: cabeceras(medico, tenantId),
    responseType: 'arraybuffer',
    timeout: 30000,
    validateStatus: (s) => s === 200 || s === 404,
  });
  if (r.status === 404) return null;
  return { mime: String(r.headers['content-type'] || 'application/octet-stream'), buffer: Buffer.from(r.data) };
}
