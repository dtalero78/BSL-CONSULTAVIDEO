import { useState, useEffect } from 'react';
import apiService, { ResumenPostincapacidad, ResumenPostincapacidadData } from '../services/api.service';

/**
 * Resumen de la historia que el paciente subió desde el link de WhatsApp (post-incapacidad,
 * recomendaciones, seguimiento y valoración ocupacional; Daniel, 27-nov y 2-dic-2026). Lo arma
 * BSL-PLATAFORMA2 al terminar el Análisis Postincapacidad; el médico presencial ve lo mismo en
 * Órdenes (public/js/resumen-postincapacidad.js, mismo diseño en tema claro). Las cifras las
 * calcula código, no la IA.
 *
 * Diseño (Daniel, 14-dic-2026: "más legible, con fichas, cards y diagramas, para leer rápido"):
 * veredicto con color → cuatro fichas de cifras → línea de tiempo del periodo → diagnósticos y
 * contexto → puntos a verificar agrupados por título, con el "Qué hacer" resaltado.
 */
interface Props {
  isOpen: boolean;
  onClose: () => void;
  historiaId: string;
  paciente?: string;
  tipoExamen?: string | null;
}

/**
 * Exámenes en los que el paciente sube su historia: post-incapacidad (Daniel, 27-nov-2026),
 * recomendaciones, seguimiento ocupacional y valoración ocupacional (2-dic-2026). Copia de
 * BSL-PLATAFORMA2 src/capas/reglas/historia-previa.js: solo letras, sin tildes ni espacios.
 */
const PREFIJOS_CON_HISTORIA = ['POSTINCAPACIDAD', 'RECOMENDACIONES', 'SEGUIMIENTO', 'VALORACIONOCUPACIONAL'];
export const pideHistoriaClinica = (tipoExamen?: string | null): boolean => {
  const t = String(tipoExamen || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  return !!t && PREFIJOS_CON_HISTORIA.some((p) => t.startsWith(p));
};

type Tramo = { desde: string; hasta: string; dias: number };
type Alerta = ResumenPostincapacidad['alertas'][number];

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const dias = (n: number) => (n === 1 ? 'día' : 'días');

// 'DD/MM/YYYY' → número de día (para la línea de tiempo; sin zona horaria).
const diaNumero = (dmy: string): number | null => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dmy || ''));
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) / 864e5 : null;
};

/**
 * Agrupa los puntos a verificar con el mismo título y origen (el análisis repite uno por soporte
 * o por día). No se pierde nada: cada detalle y cada "qué hacer" distinto queda en el grupo.
 */
type Grupo = { titulo: string; origen: string; veces: number; detalles: string[]; queHacer: string[] };
const agruparAlertas = (alertas: Alerta[] = []): Grupo[] => {
  const grupos: Grupo[] = [];
  const porClave = new Map<string, Grupo>();
  const sumar = (lista: string[], texto?: string) => {
    const t = String(texto || '').trim();
    if (t && !lista.includes(t)) lista.push(t);
  };
  for (const a of alertas) {
    const clave = `${String(a.titulo || '').trim().toLowerCase()}|${a.origen || ''}`;
    let g = porClave.get(clave);
    if (!g) {
      g = { titulo: a.titulo, origen: a.origen, veces: 0, detalles: [], queHacer: [] };
      porClave.set(clave, g);
      grupos.push(g);
    }
    g.veces += 1;
    sumar(g.detalles, a.detalle);
    sumar(g.queHacer, a.queHacer);
  }
  return grupos;
};

type Color = 'rojo' | 'ambar' | 'verde';
const veredicto = (r: ResumenPostincapacidad): { color: Color; ico: string; txt: string; det: string } => {
  const n = r.alertasTotal || 0;
  const puntos = n ? `${plural(n, 'punto', 'puntos')} a verificar.` : '';
  if (r.soportes > 0 && !r.soportesQueCertifican) {
    return { color: 'rojo', ico: '!', txt: 'Ningún soporte certifica días de incapacidad',
      det: `${plural(r.soportes, 'documento revisado', 'documentos revisados')}, ninguno es un certificado con días. ${puntos}` };
  }
  if (r.dia180) return { color: 'rojo', ico: '!', txt: 'Superó los 180 días de incapacidad', det: puntos };
  if (n || r.diasSinSoporte || r.dia120) {
    const partes: string[] = [];
    if (r.diasSinSoporte) partes.push(`${plural(r.diasSinSoporte, 'día', 'días')} sin soporte en el periodo`);
    if (r.dia120) partes.push('superó los 120 días');
    return { color: 'ambar', ico: n ? String(n) : '!', txt: n ? `${plural(n, 'punto', 'puntos')} a verificar antes del concepto` : 'Revisar antes del concepto', det: partes.join(' · ') };
  }
  return { color: 'verde', ico: '✓', txt: 'Sin inconsistencias en los soportes',
    det: `${plural(r.diasCertificados, 'día certificado', 'días certificados')} en ${plural(r.soportes, 'soporte', 'soportes')}.` };
};

const COLOR_VEREDICTO: Record<Color, { caja: string; ico: string }> = {
  rojo: { caja: 'bg-red-500/10 border-red-500/40 text-red-200', ico: 'bg-red-600' },
  ambar: { caja: 'bg-amber-500/10 border-amber-500/40 text-amber-100', ico: 'bg-amber-600' },
  verde: { caja: 'bg-emerald-500/10 border-emerald-500/40 text-emerald-100', ico: 'bg-emerald-600' },
};

const Titulo = ({ children, extra }: { children: React.ReactNode; extra?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2 mb-2.5">
    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">{children}</h3>
    {extra}
  </div>
);

const Chip = ({ children, verde, largo }: { children: React.ReactNode; verde?: boolean; largo?: boolean }) => (
  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${largo ? 'max-w-full break-words' : 'whitespace-nowrap'} ${verde ? 'bg-[#00a884]/20 text-[#5fe0c0]' : 'bg-white/10 text-gray-200'}`}>
    {children}
  </span>
);

const Card = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-[#111b21] border border-gray-700 rounded-xl p-3.5 ${className}`}>{children}</div>
);

const Ficha = ({ valor, unidad, etiqueta, nota, tono }: { valor: number | string; unidad?: string; etiqueta: string; nota?: string; tono: 'azul' | 'verde' | 'rojo' | 'gris' }) => {
  const borde = { azul: 'border-t-[#00a884]', verde: 'border-t-emerald-500', rojo: 'border-t-red-500', gris: 'border-t-gray-500' }[tono];
  return (
    <div className={`bg-[#111b21] border border-gray-700 border-t-4 ${borde} rounded-xl px-3.5 py-3`}>
      <div className={`text-2xl sm:text-3xl font-extrabold leading-tight ${tono === 'rojo' ? 'text-red-400' : 'text-white'}`}>
        {valor}
        {unidad && <span className="text-sm font-semibold text-gray-400 ml-1">{unidad}</span>}
      </div>
      <div className="text-[13px] text-gray-300 mt-0.5">{etiqueta}</div>
      {nota && <div className="text-xs text-gray-500 mt-1">{nota}</div>}
    </div>
  );
};

const RAYADO = 'repeating-linear-gradient(45deg,#EF4444 0 6px,#F87171 6px 12px)';

const LineaDeTiempo = ({ r }: { r: ResumenPostincapacidad }) => {
  if (!r.periodo) return null;
  const ini = diaNumero(r.periodo.desde);
  const fin = diaNumero(r.periodo.hasta);
  // Un periodo de un solo día no necesita diagrama: las fichas ya lo dicen.
  if (ini == null || fin == null || fin <= ini) return null;
  const total = fin - ini + 1;
  const segmento = (t: Tramo, hueco: boolean, i: number) => {
    const a = diaNumero(t.desde), b = diaNumero(t.hasta);
    if (a == null || b == null) return null;
    return (
      <div
        key={(hueco ? 'h' : 'c') + i}
        className="absolute top-0 bottom-0"
        title={`${t.desde} a ${t.hasta} (${plural(t.dias, 'día', 'días')})`}
        style={{
          left: `${(Math.max(0, a - ini) / total) * 100}%`,
          width: `${(Math.max(1, b - a + 1) / total) * 100}%`,
          background: hueco ? RAYADO : '#10B981',
        }}
      />
    );
  };
  const todos = [
    ...(r.tramos || []).map((t) => ({ ...t, hueco: false })),
    ...(r.vacios || []).map((t) => ({ ...t, hueco: true })),
  ].sort((x, y) => (diaNumero(x.desde) || 0) - (diaNumero(y.desde) || 0));
  return (
    <Card className="mb-3.5">
      <Titulo extra={<Chip>{plural(r.periodo.dias || total, 'día', 'días')}</Chip>}>Línea de tiempo del periodo</Titulo>
      <div className="relative h-6 rounded-lg bg-gray-700 overflow-hidden">
        {(r.tramos || []).map((t, i) => segmento(t, false, i))}
        {(r.vacios || []).map((t, i) => segmento(t, true, i))}
      </div>
      <div className="flex justify-between text-xs text-gray-400 mt-1.5">
        <span>{r.periodo.desde}</span>
        <span>{r.periodo.hasta}</span>
      </div>
      <div className="flex flex-wrap gap-3.5 text-xs text-gray-300 mt-2">
        <span><i className="inline-block w-3 h-3 rounded-sm align-[-2px] mr-1.5 bg-emerald-500" />Certificado</span>
        <span><i className="inline-block w-3 h-3 rounded-sm align-[-2px] mr-1.5" style={{ background: RAYADO }} />Sin soporte</span>
        <span><i className="inline-block w-3 h-3 rounded-sm align-[-2px] mr-1.5 bg-gray-700" />Sin datos</span>
      </div>
      {todos.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {todos.map((t, i) => (
            <span
              key={i}
              className={`text-xs px-2.5 py-0.5 rounded-full border ${t.hueco ? 'bg-red-500/10 border-red-500/40 text-red-200' : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'}`}
            >
              {t.hueco ? '✗' : '✓'} {t.desde} → {t.hasta} · {plural(t.dias, 'día', 'días')}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
};

const Diagnosticos = ({ r }: { r: ResumenPostincapacidad }) => {
  const dx = r.diagnosticos || [];
  const max = Math.max(...dx.map((d) => d.soportes || 0), 1);
  return (
    <Card>
      <Titulo extra={<Chip>CIE-10</Chip>}>Diagnósticos</Titulo>
      {!dx.length && <p className="text-xs text-gray-400">Los soportes no traen diagnósticos codificados.</p>}
      {dx.map((d, i) => (
        <div key={d.codigo + i} className={`flex gap-2.5 items-start ${i ? 'pt-2 mt-2 border-t border-gray-800' : ''}`}>
          <span className="font-mono text-xs font-bold bg-[#00a884] text-[#0b141a] rounded-md px-1.5 py-0.5 mt-0.5 flex-none">{d.codigo}</span>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-white">{d.descripcion || 'Sin descripción en el soporte'}</div>
            <div className="h-1.5 rounded-full bg-gray-700 mt-1.5 overflow-hidden">
              <div className="h-full rounded-full bg-sky-400" style={{ width: `${((d.soportes || 0) / max) * 100}%` }} />
            </div>
            <div className="text-xs text-gray-400 mt-0.5">Aparece en {plural(d.soportes, 'soporte', 'soportes')}</div>
          </div>
        </div>
      ))}
    </Card>
  );
};

const COLORES_NIVEL = ['#00a884', '#60A5FA', '#F59E0B', '#A78BFA', '#94A3B8'];
const ContextoAtencion = ({ r }: { r: ResumenPostincapacidad }) => {
  const niveles = (r.porNivel || []).filter((n) => n.dias > 0);
  const totalNivel = niveles.reduce((s, n) => s + n.dias, 0) || 1;
  const prestadores = (r.prestadores || []).filter(Boolean);
  const nada = !niveles.length && !r.origenes?.length && !prestadores.length;
  return (
    <Card>
      <Titulo>Contexto de la atención</Titulo>
      {nada && <p className="text-xs text-gray-400">Los soportes no traen nivel de atención, origen ni prestador.</p>}
      {niveles.length > 0 && (
        <div className="mb-3">
          <div className="text-xs text-gray-400 mb-1.5">Nivel de atención (días)</div>
          <div className="flex h-3.5 rounded-full overflow-hidden bg-gray-700">
            {niveles.map((n, i) => (
              <span key={i} title={`${n.nivel}: ${plural(n.dias, 'día', 'días')}`} style={{ width: `${(n.dias / totalNivel) * 100}%`, background: COLORES_NIVEL[i % COLORES_NIVEL.length] }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-gray-300 mt-1.5">
            {niveles.map((n, i) => (
              <span key={i}><i className="inline-block w-3 h-3 rounded-sm align-[-2px] mr-1.5" style={{ background: COLORES_NIVEL[i % COLORES_NIVEL.length] }} />{n.nivel} · {n.dias} d</span>
            ))}
          </div>
        </div>
      )}
      {r.origenes?.length > 0 && (
        <div className="mb-3">
          <div className="text-xs text-gray-400 mb-1.5">Origen</div>
          <div className="flex flex-wrap gap-1.5">
            {r.origenes.map((o) => <Chip key={o} verde>{o.charAt(0).toUpperCase() + o.slice(1).replace(/_/g, ' ')}</Chip>)}
          </div>
        </div>
      )}
      {prestadores.length > 0 && (
        <div>
          <div className="text-xs text-gray-400 mb-1.5">Quién los emitió</div>
          <div className="flex flex-wrap gap-1.5">{prestadores.map((p, i) => <Chip key={p + i} largo>{p}</Chip>)}</div>
        </div>
      )}
    </Card>
  );
};

const PuntosAVerificar = ({ r }: { r: ResumenPostincapacidad }) => {
  const grupos = agruparAlertas(r.alertas);
  const mostradas = r.alertas?.length || 0;
  return (
    <div>
      <Titulo extra={r.alertasTotal ? <Chip>{r.alertasTotal} en total</Chip> : undefined}>Puntos a verificar</Titulo>
      {!grupos.length && <Card>No se encontraron inconsistencias en los soportes.</Card>}
      <div className="grid gap-2.5">
        {grupos.map((a, i) => {
          const calculo = a.origen === 'deterministica';
          return (
            <details
              key={i}
              open={i < 3}
              className={`group bg-[#111b21] border border-gray-700 border-l-[5px] ${calculo ? 'border-l-indigo-500' : 'border-l-amber-500'} rounded-xl overflow-hidden`}
            >
              <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer px-3.5 py-2.5 flex gap-2.5 items-start">
                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold flex-none ${calculo ? 'bg-indigo-500/20 text-indigo-200' : 'bg-amber-500/20 text-amber-200'}`}>{i + 1}</span>
                <span className="flex-1 font-bold text-white">{a.titulo}</span>
                {a.veces > 1 && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-gray-300">×{a.veces}</span>}
                <span className={`hidden sm:inline text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${calculo ? 'bg-indigo-500/20 text-indigo-200' : 'bg-amber-500/20 text-amber-200'}`}>
                  {calculo ? 'Cálculo' : 'Leído en los documentos'}
                </span>
                <span className="text-gray-500 transition-transform group-open:rotate-90 flex-none">›</span>
              </summary>
              {(a.detalles.length > 0 || a.queHacer.length > 0) && (
                <div className="px-3.5 pb-3 sm:pl-12 text-gray-300">
                  <span className={`sm:hidden inline-block mb-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full ${calculo ? 'bg-indigo-500/20 text-indigo-200' : 'bg-amber-500/20 text-amber-200'}`}>
                    {calculo ? 'Cálculo' : 'Leído en los documentos'}
                  </span>
                  {a.detalles.length === 1 && <div>{a.detalles[0]}</div>}
                  {a.detalles.length > 1 && (
                    <ul className="list-disc pl-5 space-y-0.5">{a.detalles.map((t, j) => <li key={j}>{t}</li>)}</ul>
                  )}
                  {a.queHacer.map((t, j) => (
                    <div key={j} className="mt-2 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2.5 py-2 text-sky-100">
                      <b className="block text-[11px] uppercase tracking-wider text-sky-300 mb-0.5">Qué hacer</b>
                      {t}
                    </div>
                  ))}
                </div>
              )}
            </details>
          );
        })}
      </div>
      {r.alertasTotal > mostradas && (
        <p className="text-xs text-gray-400 mt-2">Y {r.alertasTotal - mostradas} más en el análisis completo.</p>
      )}
    </div>
  );
};

const Resumen = ({ r }: { r: ResumenPostincapacidad }) => {
  const v = veredicto(r);
  const c = COLOR_VEREDICTO[v.color];
  return (
    <>
      <div className={`flex gap-3 items-center border rounded-xl px-3.5 py-3 mb-3.5 ${c.caja}`}>
        <div className={`w-9 h-9 rounded-full flex items-center justify-center font-extrabold text-white flex-none ${c.ico}`}>{v.ico}</div>
        <div>
          <div className="font-bold text-[15px]">{v.txt}</div>
          {v.det && <div className="text-[13px] opacity-90">{v.det}</div>}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-3.5">
        <Ficha tono="azul" valor={r.diasCertificados} unidad={dias(r.diasCertificados)} etiqueta="Certificados" nota="Suma de los certificados de incapacidad" />
        <Ficha
          tono={r.soportesQueCertifican ? 'verde' : 'rojo'}
          valor={r.soportes}
          etiqueta={r.soportes === 1 ? 'Soporte revisado' : 'Soportes revisados'}
          nota={`${r.soportesQueCertifican} ${r.soportesQueCertifican === 1 ? 'certifica' : 'certifican'} días`}
        />
        <Ficha
          tono={r.diasSinSoporte ? 'rojo' : 'verde'}
          valor={r.diasSinSoporte}
          unidad={dias(r.diasSinSoporte)}
          etiqueta="Sin soporte"
          nota={r.diasSinSoporte ? 'Huecos dentro del periodo' : 'El periodo está cubierto'}
        />
        <Ficha
          tono="gris"
          valor={r.periodo ? r.periodo.dias : '—'}
          unidad={r.periodo ? dias(r.periodo.dias) : undefined}
          etiqueta="Periodo"
          nota={r.periodo ? `${r.periodo.desde} → ${r.periodo.hasta}` : 'Sin fechas en los soportes'}
        />
      </div>

      {(r.dia120 || r.dia180) && (
        <div className="flex gap-2 items-center bg-orange-500/10 border border-orange-500/40 text-orange-200 rounded-lg px-3 py-2 mb-3.5 font-semibold text-[13.5px]">
          ⚠ {r.dia180 ? 'Superó los 180 días de incapacidad acumulada.' : 'Superó los 120 días de incapacidad acumulada.'}
        </div>
      )}

      <LineaDeTiempo r={r} />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-3 mb-3.5">
        <Diagnosticos r={r} />
        <ContextoAtencion r={r} />
      </div>

      <PuntosAVerificar r={r} />
    </>
  );
};

const fechaHora = (iso: string | null) => {
  if (!iso) return '';
  const f = new Date(iso);
  if (isNaN(f.getTime())) return '';
  return new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }).format(f);
};

export const PostincapacidadResumenModal = ({ isOpen, onClose, historiaId, paciente, tipoExamen }: Props) => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [datos, setDatos] = useState<ResumenPostincapacidadData | null>(null);

  useEffect(() => {
    if (!isOpen || !historiaId) return;
    let vigente = true;
    setIsLoading(true);
    setError(null);
    setDatos(null);
    apiService
      .getResumenPostincapacidad(historiaId)
      .then((d) => { if (vigente) setDatos(d); })
      .catch((err: any) => { if (vigente) setError(err?.message || 'No se pudo cargar el resumen'); })
      .finally(() => { if (vigente) setIsLoading(false); });
    return () => { vigente = false; };
  }, [isOpen, historiaId]);

  useEffect(() => {
    if (!isOpen) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const r = datos?.resumen;
  let vacio: { ico: string; txt: string } | null = null;
  if (datos && !r) {
    vacio = !datos.disponible
      ? { ico: '⏳', txt: 'El resumen todavía no está disponible.' }
      : datos.analisisSinResumen
        ? { ico: '📄', txt: 'Hay un análisis de esta historia hecho antes de que existiera el resumen. Pide que lo abran una vez en Órdenes de la plataforma y vuelve a abrir esta ventana.' }
        : datos.enCurso
          ? { ico: '⏳', txt: 'Estamos analizando los documentos que subió el paciente. Vuelve a abrir esta ventana en unos minutos.' }
          : datos.fallo
            ? { ico: '⚠️', txt: 'No se pudieron analizar los documentos que subió el paciente (por ejemplo, fotos que no se leen). Pídele que los envíe de nuevo.' }
            : datos.documentosSinEnviar > 0
              ? { ico: '📄', txt: 'El paciente subió documentos, pero todavía no los envió a análisis.' }
              : { ico: '📭', txt: 'El paciente todavía no ha subido su historia clínica.' };
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-stretch sm:items-center justify-center z-[60] p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="bg-[#1f2c34] sm:rounded-2xl shadow-2xl w-full max-w-[1040px] max-h-[100dvh] sm:max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-gray-700 bg-[#111b21]">
          <div>
            <h2 className="text-lg font-bold text-[#00a884] leading-tight">Historia que subió el paciente</h2>
            <div className="flex flex-wrap gap-1.5 items-center mt-1.5 text-[13px] text-gray-400">
              {paciente && <span>{paciente}</span>}
              {tipoExamen && <Chip verde largo>{String(tipoExamen).trim()}</Chip>}
              {datos?.origen === 'paciente' && <Chip>Subido por el paciente</Chip>}
              {datos?.completadoAt && <span>Analizado {fechaHora(datos.completadoAt)}</span>}
            </div>
          </div>
          <button onClick={onClose} className="w-9 h-9 flex-none rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white flex items-center justify-center transition" aria-label="Cerrar">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-3.5 sm:px-5 pt-4 pb-5 overflow-y-auto text-sm leading-relaxed text-gray-200">
          {isLoading && <p className="text-center text-gray-400 py-10">⏳ Cargando…</p>}
          {error && <p className="text-center text-red-400 py-10">⚠️ No se pudo cargar el resumen: {error}</p>}
          {datos?.contextoCaso && !isLoading && (
            <div className="mb-3.5">
              <Titulo>Contexto del caso · lo escribió la empresa</Titulo>
              <p className="whitespace-pre-wrap bg-[#111b21] border border-gray-700 border-l-[5px] border-l-[#00a884] rounded-xl px-3.5 py-3">{datos.contextoCaso}</p>
            </div>
          )}
          {vacio && (
            <div className="text-center text-gray-300 py-10">
              <div className="text-3xl mb-2">{vacio.ico}</div>
              {vacio.txt}
            </div>
          )}

          {r && !isLoading && (
            <>
              <Resumen r={r} />
              <p className="text-xs text-gray-500 mt-4">
                {datos?.enCurso ? 'Hay documentos nuevos en análisis; este resumen se actualizará. ' : ''}
                {!datos?.enCurso && datos?.documentosSinEnviar
                  ? `El paciente subió ${plural(datos.documentosSinEnviar, 'documento', 'documentos')} más que no ha enviado a análisis. `
                  : ''}
                {datos?.fallo ? 'El último análisis de documentos nuevos falló. ' : ''}
                Las cifras se calculan de los soportes; los puntos a verificar no prueban nada por sí solos: el concepto es del médico.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
