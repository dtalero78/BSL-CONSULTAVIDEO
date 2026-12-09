// La sala del paciente se deja embeber en las páginas de Cardif; el resto no.
import { permitirMarcoDeAliados, FRAME_ANCESTORS, DOMINIOS_CARDIF } from '../marco-aliados.middleware';

function respuesta() {
  const h: Record<string, string> = { 'X-Frame-Options': 'SAMEORIGIN' };
  return {
    h,
    removeHeader: (n: string) => { delete h[n]; },
    setHeader: (n: string, v: string) => { h[n] = v; },
  } as any;
}

describe('permitirMarcoDeAliados', () => {
  it('en /patient/* quita X-Frame-Options y pone frame-ancestors con Cardif', () => {
    const res = respuesta();
    let siguio = false;
    permitirMarcoDeAliados({ path: '/patient/sala-1' } as any, res, () => { siguio = true; });
    expect(siguio).toBe(true);
    expect(res.h['X-Frame-Options']).toBeUndefined();
    expect(res.h['Content-Security-Policy']).toBe(FRAME_ANCESTORS);
    expect(FRAME_ANCESTORS).toContain('https://*.manejatuseguro.com');
    expect(FRAME_ANCESTORS).toContain('https://segurocercadeti.com.co');
  });

  it('el panel del médico y el resto siguen sin poder embeberse', () => {
    for (const path of ['/', '/doctor/sala-1', '/panel-medico', '/api/video/token', '/patient']) {
      const res = respuesta();
      permitirMarcoDeAliados({ path } as any, res, () => {});
      expect(res.h['X-Frame-Options']).toBe('SAMEORIGIN');
      expect(res.h['Content-Security-Policy']).toBeUndefined();
    }
  });

  it('los dominios van en minúsculas, sin esquema ni rutas, y sin repetir', () => {
    for (const d of DOMINIOS_CARDIF) expect(d).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    expect(new Set(DOMINIOS_CARDIF).size).toBe(DOMINIOS_CARDIF.length);
    expect(DOMINIOS_CARDIF.length).toBe(25);
  });
});
