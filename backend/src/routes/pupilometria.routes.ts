// POST /api/video/pupilometria/:historiaId → guarda la pupilometría que pidió el médico en la
// videoconsulta (ver services/pupilometria.service.ts). Mismo ingreso que la consulta de medicina
// general: el alias del médico en X-Medico, y solo el médico asignado a la orden.
// Nunca 502/503/504 (Cloudflare los reemplaza por su página).
import { Router, Request, Response } from 'express';
import medicinaGeneralController, { ipDe } from '../controllers/medicina-general.controller';
import pupilometriaService, { PupilometriaService } from '../services/pupilometria.service';
import { ErrorHttp } from '../services/medicina-general.service';
import tenantService from '../services/tenant.service';

type ResolverTenant = (req: Request) => Promise<string>;

const tenantPorHostname: ResolverTenant = async (req) => {
  const hostname = req.hostname || (req.headers.host || '').split(':')[0];
  const tenant = await tenantService.getByHostname(hostname);
  return tenant.id;
};

export function crearRutasPupilometria(
  servicio: PupilometriaService = pupilometriaService,
  resolverTenant: ResolverTenant = tenantPorHostname
): Router {
  const router = Router();
  router.post('/:historiaId', medicinaGeneralController.requerirSesion, async (req: Request, res: Response) => {
    try {
      const tenantId = await resolverTenant(req);
      const r = await servicio.guardar(req.params.historiaId, tenantId, req.medicoSesion ?? '', req.body?.resultado, {
        endpoint: req.originalUrl,
        metodo: req.method,
        ip: ipDe(req),
        userAgent: req.headers['user-agent'] || null,
      });
      console.log(`👁️ [Pupilometria] Guardada ${tenantId}/${req.params.historiaId} por ${req.medicoSesion}`);
      res.status(200).json(r);
    } catch (error) {
      if (error instanceof ErrorHttp) {
        res.status(error.status).json({ error: error.message, ...(error.campo ? { campo: error.campo } : {}) });
        return;
      }
      console.error('❌ [Pupilometria] guardar:', (error as any)?.message ?? error);
      res.status(500).json({ error: 'No se pudo guardar la pupilometría' });
    }
  });
  return router;
}

export default crearRutasPupilometria();
