/**
 * Vista mínima del paciente de un aliado (Grupo MOK / ORIONT, dentro de las páginas de Cardif).
 * MOK pidió (7-dic-2026) que dentro de su página no salga el logo de ORIONT ni pantallas de más:
 * solo el médico y el botón para entrar. Se activa en /patient/* cuando la plataforma manda
 * `vista=aliado` o cuando la sala está dentro de un iframe. El resto de pacientes no cambia.
 */
export function esVistaAliado(): boolean {
  if (typeof window === 'undefined' || !window.location.pathname.startsWith('/patient/')) return false;
  if (new URLSearchParams(window.location.search).get('vista') === 'aliado') return true;
  try {
    return window.self !== window.top;
  } catch {
    return true; // un marco de otro dominio no deja leer window.top: estamos embebidos
  }
}

/**
 * ¿La orden es de una teleconsulta de aliado (MOK)? Esas órdenes las crea PLATAFORMA2 con `_id`
 * que empieza por `tco_`. El médico usa entonces un fondo sin logo: el paciente de Cardif no
 * conoce a BSL (Daniel, 17-dic-2026).
 */
export function esOrdenDeAliado(historiaId?: string | null): boolean {
  return typeof historiaId === 'string' && historiaId.startsWith('tco_');
}
