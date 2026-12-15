// Pupilometría pedida por el médico en la videoconsulta (Daniel, 15-dic-2026).
import { limpiarPupilometria, PupilometriaService } from '../pupilometria.service';

const RESULTADO = {
  realizado: true,
  fecha: '1999-01-01T00:00:00Z',
  camara: '1280x960',
  duracion_s: 44.6,
  fotos: ['data:image/jpeg;base64,AAAA'],
  secciones: [{
    title: 'Pupilas', note: 'Nota', extra: { raro: 1 },
    rows: [{ label: 'Ratio con luz', od: '0.310', oi: '0.305', reading: 'Mediana', exp: true, sql: 'x' }],
    flags: [['ok', 'Sin diferencia'], ['<b>', 'Otra'], ['warn', '']],
  }],
};

describe('limpiarPupilometria', () => {
  const ahora = new Date('2026-12-15T19:30:00Z');

  it('se queda solo con lo que pinta la historia; fecha y médico los pone el servidor', () => {
    const p = limpiarPupilometria(RESULTADO, 'SIXTA', ahora);
    expect(p.fecha).toBe('2026-12-15T19:30:00.000Z');
    expect(p.medico).toBe('SIXTA');
    expect(p.origen).toBe('teleconsulta');
    expect(p.duracion_s).toBe(45);
    expect((p as any).fotos).toBeUndefined();
    expect(p.secciones).toEqual([{
      title: 'Pupilas', note: 'Nota',
      rows: [{ label: 'Ratio con luz', od: '0.310', oi: '0.305', value: undefined, reading: 'Mediana', exp: true }],
      flags: [['ok', 'Sin diferencia'], ['warn', 'Otra']],
    }]);
  });

  it('corta textos largos y limita filas', () => {
    const largo = { ...RESULTADO, secciones: [{ title: 'x'.repeat(5000), rows: Array.from({ length: 50 }, () => ({ label: 'a', od: '0.3' })), flags: [] }] };
    const p = limpiarPupilometria(largo, 'SIXTA', ahora);
    expect(p.secciones[0].title!.length).toBe(100);
    expect(p.secciones[0].rows.length).toBe(12);
  });

  it('cámara rara no pasa', () => {
    expect(limpiarPupilometria({ ...RESULTADO, camara: '<script>' }, 'S', ahora).camara).toBeUndefined();
  });

  it('no realizada guarda el motivo', () => {
    const p = limpiarPupilometria({ realizado: false, motivo: 'No se pudo abrir la cámara (NotFoundError).' }, 'S', ahora);
    expect(p).toMatchObject({ realizado: false, motivo: 'No se pudo abrir la cámara (NotFoundError).', secciones: [] });
  });

  it('sin una sola cifra medida (no se vio la cara) cuenta como no realizada', () => {
    const sinCara = { realizado: true, secciones: [
      { title: 'Pupilas', rows: [{ label: 'Ratio', od: '—', oi: '—' }, { label: 'Dif', value: '—' }, { label: 'Constricción', od: '— %', oi: 'NaN %' }], flags: [['warn', 'No se pudo medir']] },
      [], 'x',
    ] };
    const p = limpiarPupilometria(sinCara, 'S', ahora);
    expect(p.realizado).toBe(false);
    expect(p.motivo).toMatch(/No se pudo medir la pupila/);
    expect(p.secciones).toEqual([]);
  });

  it('400 sin forma mínima', () => {
    expect(() => limpiarPupilometria(null, 'S')).toThrow(/Falta/);
    expect(() => limpiarPupilometria({ secciones: [] }, 'S')).toThrow(/si la prueba se hizo/);
    expect(limpiarPupilometria({ realizado: true, secciones: [] }, 'S').realizado).toBe(false);
  });
});

function clienteFalso(medico: string | null, yaHecha = false) {
  const consultas: Array<{ sql: string; params: unknown[] }> = [];
  const cliente: any = {
    consultas,
    release: jest.fn(),
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      consultas.push({ sql, params });
      if (/SELECT medico/.test(sql)) return medico === null ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ medico, ya_hecha: yaHecha }] };
      return { rowCount: 1, rows: [] };
    }),
  };
  return cliente;
}

describe('PupilometriaService.guardar', () => {
  it('guarda en pruebaPupilas con tenant, deja auditoría y confirma', async () => {
    const c = clienteFalso('sixta ');
    const r = await new PupilometriaService(async () => c).guardar('hc1', 'bsl', 'SIXTA', RESULTADO, { ip: '1.2.3.4' });
    expect(r.guardada).toBe(true);
    const sqls = c.consultas.map((q: any) => q.sql);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls[1]).toMatch(/tenant_id = \$2 AND deleted_at IS NULL\s+FOR UPDATE/);
    const update = c.consultas.find((q: any) => /UPDATE "HistoriaClinica"/.test(q.sql));
    expect(update.sql).toMatch(/"pruebaPupilas" = \$3::jsonb/);
    expect(update.sql).toMatch(/tenant_id = \$2/);
    expect(update.params.slice(0, 2)).toEqual(['hc1', 'bsl']);
    expect(JSON.parse(update.params[2] as string).medico).toBe('SIXTA');
    const audit = c.consultas.find((q: any) => /INSERT INTO audit_log/.test(q.sql));
    expect(audit.params[3]).toBe(JSON.stringify({ pruebaPupilas: { realizado: true, origen: 'teleconsulta' } }));
    expect(sqls[sqls.length - 1]).toBe('COMMIT');
    expect(c.release).toHaveBeenCalled();
  });

  it('otro médico: 403, no escribe', async () => {
    const c = clienteFalso('GINA');
    await expect(new PupilometriaService(async () => c).guardar('hc1', 'bsl', 'SIXTA', RESULTADO)).rejects.toMatchObject({ status: 403 });
    expect(c.consultas.some((q: any) => /UPDATE "HistoriaClinica"/.test(q.sql))).toBe(false);
    expect(c.consultas.map((q: any) => q.sql)).toContain('ROLLBACK');
  });

  it('sin orden (o borrada): 404', async () => {
    const c = clienteFalso(null);
    await expect(new PupilometriaService(async () => c).guardar('hc1', 'bsl', 'SIXTA', RESULTADO)).rejects.toMatchObject({ status: 404 });
  });

  it('resultado inválido: 400 sin tocar la base', async () => {
    const c = clienteFalso('SIXTA');
    await expect(new PupilometriaService(async () => c).guardar('hc1', 'bsl', 'SIXTA', 'hola')).rejects.toMatchObject({ status: 400 });
    expect(c.query).not.toHaveBeenCalled();
  });

  it('una no realizada no pisa una hecha', async () => {
    const c = clienteFalso('SIXTA', true);
    const r = await new PupilometriaService(async () => c).guardar('hc1', 'bsl', 'SIXTA', { realizado: false, motivo: 'x' });
    expect(r).toMatchObject({ guardada: false, conservada: true });
    expect(c.consultas.some((q: any) => /UPDATE "HistoriaClinica"/.test(q.sql))).toBe(false);
  });

  it('una realizada sí reemplaza a la anterior', async () => {
    const c = clienteFalso('SIXTA', true);
    const r = await new PupilometriaService(async () => c).guardar('hc1', 'bsl', 'SIXTA', RESULTADO);
    expect(r).toMatchObject({ guardada: true, conservada: false });
  });
});
