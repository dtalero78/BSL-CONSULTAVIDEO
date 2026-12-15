// Panel del médico para la pupilometría (ver hooks/usePupilometria.ts). Pide la prueba, muestra en
// qué va el paciente y el resultado, que ya quedó guardado en la historia clínica.
// En celular (390 px) ocupa el ancho de abajo; en computador, una tarjeta a la derecha.
import type { FaseMedico, ResultadoPupilometria } from '../hooks/usePupilometria';

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  conectado: boolean;
  pacienteEnLlamada: boolean;
  tieneOrden: boolean;
  fase: FaseMedico;
  resultado: ResultadoPupilometria | null;
  errorGuardar: string | null;
  sinConfirmar: boolean;
  conservada: boolean;
  camaraNoVolvio: boolean;
  onPedir: () => void;
  onCancelar: () => void;
  onReintentarGuardar: () => void;
}

const boton = 'w-full min-h-[44px] rounded-xl px-4 py-2.5 font-semibold transition disabled:bg-gray-600 disabled:cursor-not-allowed';

function Resultado({ resultado }: { resultado: ResultadoPupilometria }) {
  if (!resultado.realizado) {
    return <p className="text-sm text-amber-300">No se pudo realizar: {resultado.motivo || 'sin motivo registrado'}</p>;
  }
  return (
    <div className="space-y-3">
      {(resultado.secciones || []).map((s, i) => (
        <div key={i}>
          {s.rows && s.rows.length > 0 && (
            <table className="w-full text-xs text-gray-200 border-collapse">
              <thead>
                <tr className="text-gray-400">
                  <th className="text-left font-normal py-1 pr-2">Medida</th>
                  <th className="text-right font-normal py-1 px-1">OD</th>
                  <th className="text-right font-normal py-1 pl-1">OI</th>
                </tr>
              </thead>
              <tbody>
                {s.rows.map((f, j) => (
                  <tr key={j} className="border-t border-white/10">
                    <td className="py-1 pr-2">
                      {f.label}
                      {f.exp && <span className="text-gray-500"> (exp.)</span>}
                    </td>
                    {f.od !== undefined || f.oi !== undefined ? (
                      <>
                        <td className="py-1 px-1 text-right tabular-nums">{f.od ?? '—'}</td>
                        <td className="py-1 pl-1 text-right tabular-nums">{f.oi ?? '—'}</td>
                      </>
                    ) : (
                      <td colSpan={2} className="py-1 pl-1 text-right tabular-nums">{f.value ?? '—'}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {s.flags && s.flags.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {s.flags.map(([tipo, msg], j) => (
                <li key={j} className={tipo === 'ok' ? 'text-emerald-300' : 'text-amber-300'}>
                  {tipo === 'ok' ? '✓' : '⚠'} {msg}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export const PupilometriaMedico = (p: Props) => {
  if (!p.abierto) return null;
  const enCurso = p.fase === 'en-curso';
  const esperando = p.fase === 'enviada' || p.fase === 'recibida' || p.fase === 'camara-negada';
  const puedePedir = p.conectado && p.pacienteEnLlamada && p.tieneOrden && !enCurso && !esperando && p.fase !== 'guardando';

  let motivoNoPuede = '';
  if (!p.tieneOrden) motivoNoPuede = 'Esta consulta todavía no tiene orden: guarde primero la historia clínica.';
  else if (!p.pacienteEnLlamada) motivoNoPuede = 'El paciente tiene que estar en la llamada.';
  else if (!p.conectado) motivoNoPuede = 'Conectando…';

  return (
    <div
      role="dialog"
      aria-label="Pupilometría"
      className="fixed z-[60] inset-x-0 bottom-0 max-h-[75vh] sm:inset-x-auto sm:bottom-28 sm:right-6 sm:w-96 sm:max-h-[70vh] overflow-y-auto bg-[#1f2c34] text-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-white/10"
    >
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <h2 className="text-base font-semibold">Pupilometría</h2>
        <button onClick={p.onCerrar} className="p-2 -mr-2 rounded-full hover:bg-white/10" aria-label="Cerrar">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="px-4 pb-4 space-y-3 text-sm">
        {p.fase === 'inactiva' && (
          <>
            <p className="text-gray-300">
              Al paciente se le abre en su celular la prueba de pupilas del asistente: pantalla blanca, luego roja y un
              destello, guiada por voz. Dura menos de un minuto y queda guardada en la historia clínica.
            </p>
            <p className="text-xs text-gray-400">
              Es experimental: en ojos oscuros puede marcar diferencias entre los ojos que no existen. Tómela como dato
              de apoyo, no como diagnóstico.
            </p>
          </>
        )}

        {esperando && (
          <div className="rounded-xl bg-white/5 p-3 space-y-1">
            {p.fase === 'enviada' && !p.sinConfirmar && <p>Enviando la prueba al celular del paciente…</p>}
            {p.fase === 'enviada' && p.sinConfirmar && (
              <p className="text-amber-300">
                Al paciente no le ha llegado. Puede que tenga la sala abierta en otra pestaña o sin conexión. Pídale que
                recargue la página e inténtelo de nuevo.
              </p>
            )}
            {p.fase === 'recibida' && <p>Le llegó al paciente. Pídale que suba el volumen y toque «Empezar».</p>}
            {p.fase === 'camara-negada' && (
              <p className="text-amber-300">
                El paciente no ha permitido la cámara. Pídale que toque el candado junto a la dirección de la página, la
                permita y toque «Ya activé la cámara».
              </p>
            )}
          </div>
        )}

        {enCurso && (
          <div className="rounded-xl bg-[#0b5cff]/20 border border-[#0b5cff]/40 p-3 space-y-1">
            <p className="font-semibold">Prueba en curso (menos de un minuto)</p>
            <p className="text-gray-200">
              No hable mientras se mide: escuchar con atención dilata la pupila. Durante la prueba no verá el video del
              paciente; lo sigue oyendo.
            </p>
          </div>
        )}
        {enCurso && (
          <button onClick={p.onCancelar} className="w-full text-xs text-gray-400 underline py-2">
            Dejar de esperar (si el paciente se desconectó; podrá pedirla de nuevo)
          </button>
        )}

        {p.fase === 'cancelada' && <p className="text-gray-300">La prueba se canceló. No se guardó nada.</p>}

        {p.camaraNoVolvio && (
          <p className="text-amber-300">
            La cámara del paciente no volvió a la llamada. Pídale que apague y prenda la cámara, o que salga y vuelva a
            entrar con el mismo link.
          </p>
        )}

        {p.resultado && (p.fase === 'guardando' || p.fase === 'guardada' || p.fase === 'error-guardar') && (
          <>
            {p.fase === 'guardando' && <p className="text-gray-300">Guardando en la historia clínica…</p>}
            {p.fase === 'guardada' && !p.conservada && <p className="text-emerald-300">✓ Guardada en la historia clínica.</p>}
            {p.fase === 'guardada' && p.conservada && (
              <p className="text-amber-300">
                Esta vez no se pudo hacer. La historia clínica conserva la pupilometría anterior, que sí se hizo.
              </p>
            )}
            {p.fase === 'error-guardar' && (
              <div className="space-y-2">
                <p className="text-red-300">No se guardó: {p.errorGuardar}</p>
                <button onClick={p.onReintentarGuardar} className={`${boton} bg-[#374045] hover:bg-[#4a5459]`}>
                  Reintentar guardar
                </button>
              </div>
            )}
            <Resultado resultado={p.resultado} />
          </>
        )}

        {esperando ? (
          <button onClick={p.onCancelar} className={`${boton} bg-[#374045] hover:bg-[#4a5459]`}>
            Cancelar
          </button>
        ) : (
          !enCurso && (
            <>
              <button onClick={p.onPedir} disabled={!puedePedir} className={`${boton} bg-[#00a884] hover:bg-[#008f6f]`}>
                {p.fase === 'inactiva' || p.fase === 'cancelada' ? 'Enviar la prueba al paciente' : 'Hacerla de nuevo'}
              </button>
              {motivoNoPuede && <p className="text-xs text-gray-400">{motivoNoPuede}</p>}
            </>
          )
        )}
        {p.fase === 'enviada' && p.sinConfirmar && (
          <button onClick={p.onPedir} disabled={!p.conectado} className={`${boton} bg-[#00a884] hover:bg-[#008f6f]`}>
            Enviar otra vez
          </button>
        )}
      </div>
    </div>
  );
};
