import { Request, Response, NextFunction } from 'express';

/**
 * Deja que la sala del PACIENTE (/patient/*) se muestre dentro de las páginas de Cardif, donde
 * Grupo MOK (marca ORIONT) pone la teleconsulta en un iframe. Pedido de MOK del 7-dic-2026; la
 * lista de dominios la mandaron el 9-dic-2026 (productivos y sus `pre.`).
 *
 * helmet manda `X-Frame-Options: SAMEORIGIN` a todo; aquí, solo para /patient/*, se cambia por
 * `Content-Security-Policy: frame-ancestors` con esta lista. El panel del médico y todo lo demás
 * siguen sin poder meterse en un iframe ajeno.
 *
 * Cada dominio entra con sus subdominios (`*.dominio`): así cubre `pre.` y `www.`.
 * Un dominio nuevo de Cardif se agrega aquí (en minúsculas, sin https ni rutas).
 */
export const DOMINIOS_CARDIF: readonly string[] = Object.freeze([
  'activatecontuseguro.com',
  'avanzacontuseguro.com',
  'brillaseguro.com',
  'conectatecontuseguro.com',
  'cuentacontuseguro.com',
  'descubretuseguro.com',
  'disfrutatuseguro.com',
  'evolucionaseguro.com',
  'facilcontuseguro.com',
  'manejatuseguro.com',
  'nuestroseguro.com',
  'protegeteconoccidente.com',
  'segurocercadeti.com.co',
  'seguroconfia.com',
  'seguroesbienestar.com',
  'seguroesparatibdb.com',
  'seguroestastu.com',
  'segurotecuida.com',
  'segurotesirve.com',
  'seguroyfacil.com',
  'tucamposeguro.com',
  'tuseguroesdigital.com',
  'tuseguroexpres.com',
  'tuseguroteconecta.com',
  'vivesegura.com',
]);

export const FRAME_ANCESTORS =
  "frame-ancestors 'self' " + DOMINIOS_CARDIF.map((d) => `https://${d} https://*.${d}`).join(' ');

export function permitirMarcoDeAliados(req: Request, res: Response, next: NextFunction): void {
  if (req.path.startsWith('/patient/')) {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', FRAME_ANCESTORS);
  }
  next();
}
