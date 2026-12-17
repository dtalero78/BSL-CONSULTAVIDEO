// Rutas de la consulta de medicina general (montadas en /api/video/medicina-general).
// Detalle de cada endpoint en controllers/medicina-general.controller.ts.
import { Router, Request, Response, NextFunction } from 'express';
import medicinaGeneralController, { crearControladorMedicinaGeneral } from '../controllers/medicina-general.controller';
import medicinaGeneralService, { ErrorHttp } from '../services/medicina-general.service';
import tenantService from '../services/tenant.service';
import { listarSoportes, leerSoporte } from '../services/teleconsulta-soportes.service';
import medicalHistoryService from '../services/medical-history.service';

type Controlador = ReturnType<typeof crearControladorMedicinaGeneral>;

/**
 * Tope de intentos de PIN por conexión: 20 cada 15 minutos. El bloqueo por médico (5 fallos → 15
 * min) frena adivinar el PIN de UNO; esto frena probar contra todos a la vez y gastar CPU (bcrypt)
 * y conexiones de la base compartida. En memoria: la app corre en una sola tarea de ECS.
 */
const VENTANA_MS = 15 * 60 * 1000;
const MAX_INTENTOS_POR_IP = 20;
const intentosPorIp = new Map<string, { desde: number; n: number }>();

/** La IP del cliente: la última de x-forwarded-for (la agrega el balanceador de AWS; no hay Cloudflare). */
function ipDelCliente(req: Request): string {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
  return xff[xff.length - 1] || req.socket?.remoteAddress || 'desconocida';
}

export function limitarIntentosDePin(req: Request, res: Response, next: NextFunction): void {
  const ahora = Date.now();
  if (intentosPorIp.size > 5000) {
    for (const [ip, v] of intentosPorIp) if (ahora - v.desde > VENTANA_MS) intentosPorIp.delete(ip);
    // Tope de memoria: si aun así sigue lleno, se vacía (el bloqueo por médico sigue protegiendo).
    if (intentosPorIp.size > 5000) intentosPorIp.clear();
  }
  const ip = ipDelCliente(req);
  const actual = intentosPorIp.get(ip);
  const registro = !actual || ahora - actual.desde > VENTANA_MS ? { desde: ahora, n: 0 } : actual;
  registro.n += 1;
  intentosPorIp.set(ip, registro);
  if (registro.n > MAX_INTENTOS_POR_IP) {
    res.status(429).json({ error: 'Demasiados intentos desde esta conexión. Espere 15 minutos.', codigo: 'DEMASIADOS_INTENTOS' });
    return;
  }
  next();
}

export function crearRutasMedicinaGeneral(controlador: Controlador = medicinaGeneralController): Router {
  const router = Router();
  // '/cie10' y '/sesion' van ANTES de '/:historiaId' para que no se tome como un id de orden.
  // '/sesion' es el ingreso con PIN; el catálogo CIE-10 queda abierto (no es de ninguna IPS).
  router.get('/cie10', controlador.buscarCie10);
  router.post('/sesion', limitarIntentosDePin, controlador.iniciarSesion);
  // La consulta, solo con la sesión del médico asignado a la orden.
  router.get('/:historiaId', controlador.requerirSesion, controlador.obtener);
  router.put('/:historiaId', controlador.requerirSesion, controlador.guardarBorrador);
  router.post('/:historiaId/cerrar', controlador.requerirSesion, controlador.cerrar);
  // Documentos que subió el paciente (solo el médico asignado a la orden; Daniel, 17-dic-2026).
  // Historia única de la persona (consultas ocupacionales y de medicina general) de la cédula DE ESTA orden.
  router.get('/:historiaId/historial', controlador.requerirSesion, historialDelPaciente);
  router.get('/:historiaId/soportes', controlador.requerirSesion, soportesDelPaciente);
  router.get('/:historiaId/soportes/:id', controlador.requerirSesion, archivoDelPaciente);
  return router;
}

export default crearRutasMedicinaGeneral();

/** 404 o 403 si el médico de la sesión no es el asignado a la orden (mismo criterio que la consulta). */
async function verificarAcceso(req: Request): Promise<{ tenantId: string; numeroId: string }> {
  const hostname = req.hostname || (req.headers.host || '').split(':')[0];
  const tenant = await tenantService.getByHostname(hostname);
  const { orden } = await medicinaGeneralService.obtener(req.params.historiaId, tenant.id, req.medicoSesion ?? '');
  return { tenantId: tenant.id, numeroId: String((orden as any)?.numeroId || '') };
}

async function historialDelPaciente(req: Request, res: Response): Promise<void> {
  try {
    const { tenantId, numeroId } = await verificarAcceso(req);
    const data = numeroId ? await medicalHistoryService.getPatientHistory(numeroId, tenantId, true) : [];
    res.status(200).json({ success: true, data });
  } catch (error) {
    fallo(res, error, 'historial');
  }
}

function fallo(res: Response, error: unknown, contexto: string): void {
  if (error instanceof ErrorHttp) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error(`❌ [MedicinaGeneral] ${contexto}:`, (error as any)?.message ?? error);
  // Nunca 502/503/504 (Cloudflare los reemplaza por su página).
  res.status(500).json({ error: 'No se pudieron leer los documentos del paciente' });
}

async function soportesDelPaciente(req: Request, res: Response): Promise<void> {
  try {
    const { tenantId } = await verificarAcceso(req);
    res.status(200).json({ data: await listarSoportes(req.params.historiaId, req.medicoSesion ?? '', tenantId) });
  } catch (error) {
    fallo(res, error, 'soportes');
  }
}

async function archivoDelPaciente(req: Request, res: Response): Promise<void> {
  try {
    const { tenantId } = await verificarAcceso(req);
    const f = await leerSoporte(req.params.historiaId, Number(req.params.id), req.medicoSesion ?? '', tenantId);
    if (!f) {
      res.status(404).json({ error: 'No se encontró el documento' });
      return;
    }
    res.set('Content-Type', f.mime);
    res.set('Cache-Control', 'private, no-store');
    res.status(200).send(f.buffer);
  } catch (error) {
    fallo(res, error, 'archivo del paciente');
  }
}
