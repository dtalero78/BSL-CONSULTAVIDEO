import { debeGrabarConsulta } from '../regla-grabacion';

describe('debeGrabarConsulta', () => {
  it.each([
    'POST-INCAPACIDAD', 'Post incapacidad', 'PostIncapacidad', 'POST INCAPACIDAD',
    'RECOMENDACIONES', 'Recomendaciones', 'Valoración Ocupacional', 'VALORACION OCUPACIONAL',
  ])('graba SIIGO + %s', (tipo) => {
    expect(debeGrabarConsulta('SIIGO', tipo)).toBe(true);
    expect(debeGrabarConsulta(' siigo ', tipo)).toBe(true);
  });

  it.each(['PRE INGRESO', 'Ingreso', 'PERIÓDICO', 'Egreso', 'RETIRO', 'Seguimiento', '', null, undefined])(
    'no graba SIIGO + %s', (tipo) => {
      expect(debeGrabarConsulta('SIIGO', tipo)).toBe(false);
    }
  );

  it('no graba otras empresas aunque el tipo sea grabable', () => {
    expect(debeGrabarConsulta('OMEGA', 'POST-INCAPACIDAD')).toBe(false);
    expect(debeGrabarConsulta('PARTICULAR', 'RECOMENDACIONES')).toBe(false);
    expect(debeGrabarConsulta(null, 'Valoración Ocupacional')).toBe(false);
  });
});
