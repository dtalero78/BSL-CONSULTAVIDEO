// Sin PIN (Daniel, 15-dic-2026): la consulta de medicina general se abre con el alias del médico en
// X-Medico. El servicio sigue exigiendo que sea el médico asignado a la orden.
import { crearControladorMedicinaGeneral } from '../medicina-general.controller';

function respuesta() {
  const r: any = { statusCode: 200, cuerpo: null };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: unknown) => { r.cuerpo = b; return r; };
  return r;
}

describe('requerirSesion sin PIN', () => {
  const ctrl = crearControladorMedicinaGeneral({} as any, async () => 'bsl');

  it('toma el médico de X-Medico, en mayúsculas y sin espacios', async () => {
    const req: any = { headers: { 'x-medico': ' sixta ' } };
    const next = jest.fn();
    await ctrl.requerirSesion(req, respuesta(), next);
    expect(next).toHaveBeenCalled();
    expect(req.medicoSesion).toBe('SIXTA');
  });

  it('sin médico responde 401 y no sigue', async () => {
    const res = respuesta();
    const next = jest.fn();
    await ctrl.requerirSesion({ headers: {} } as any, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('un token Bearer ya no sirve de nada', async () => {
    const res = respuesta();
    const next = jest.fn();
    await ctrl.requerirSesion({ headers: { authorization: 'Bearer ' + 'a'.repeat(43) } } as any, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });
});
