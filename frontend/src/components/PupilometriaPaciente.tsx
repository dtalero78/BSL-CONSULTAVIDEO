// Lado del paciente de la pupilometría que pide el médico (ver hooks/usePupilometria.ts).
//
// Carga ojos.js y guia-voz.js desde el dominio del asistente virtual, igual que la visiometría de
// BSL-PLATAFORMA2: una sola copia del código que mide. La pantalla la arma montarPruebaOjos
// (pantalla completa, encima de la llamada); este componente no pinta nada propio.
//
// - El toque de "Empezar" es obligatorio: desbloquea la voz en iPhone y es el sí del paciente.
// - Antes de medir se suelta la cámara de la llamada (a 640x360 la pupila mide pocos píxeles) y
//   al terminar se recupera. El audio de la llamada sigue todo el tiempo.
// - Nunca deja al paciente sin consulta: cualquier falla devuelve { realizado: false, motivo }.
import { useEffect, useRef } from 'react';
import type { VideoEngine } from '../video/video-engine';
import type { EstadoPaciente, ResultadoPupilometria } from '../hooks/usePupilometria';

const ASISTENTE = import.meta.env.VITE_ASISTENTE_URL || 'https://sea-lion-app-qcttp.ondigitalocean.app';

interface UiPrueba {
  titulo: HTMLElement;
  paso: HTMLElement;
  indicacion: HTMLElement;
  estado: HTMLElement;
  inicio: HTMLButtonElement;
  reintentar: HTMLButtonElement;
  guia?: Guia;
  quitar: () => void;
}

interface Guia {
  precargar: (lista?: string[]) => void;
  desbloquear: () => void;
  decir: (id: string) => Promise<void>;
  apagar: () => void;
}

interface Modulos {
  ojos: {
    montarPruebaOjos: (contenedor: HTMLElement) => UiPrueba;
    examenPupilas: (ui: UiPrueba) => Promise<ResultadoPupilometria & { camara?: string }>;
  };
  guia: Guia;
}

let modulos: Promise<Modulos> | null = null;

function cargarModulos(): Promise<Modulos> {
  if (!modulos) {
    modulos = Promise.all([
      import(/* @vite-ignore */ `${ASISTENTE}/static/js/ojos.js`),
      import(/* @vite-ignore */ `${ASISTENTE}/static/js/guia-voz.js`),
    ])
      .then(([ojos, voz]) => {
        if (typeof ojos.examenPupilas !== 'function') throw new Error('El asistente no tiene examenPupilas');
        const guia: Guia = voz.crearGuia();
        guia.precargar(voz.CLIPS_PUPILAS);
        return { ojos, guia } as Modulos;
      })
      .catch((error) => {
        modulos = null; // que la siguiente solicitud lo vuelva a intentar
        throw error;
      });
  }
  return modulos;
}

/** Espera el toque (desbloqueando la voz dentro de él) o que el médico cancele. */
function esperarToque(boton: HTMLButtonElement, guia: Guia | null, senal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (senal.aborted) return resolve(false);
    const alCancelar = () => {
      boton.onclick = null;
      resolve(false);
    };
    senal.addEventListener('abort', alCancelar, { once: true });
    boton.onclick = () => {
      if (guia) guia.desbloquear(); // síncrono, antes de cualquier await (iPhone)
      boton.onclick = null;
      senal.removeEventListener('abort', alCancelar);
      resolve(true);
    };
  });
}

/** Solo texto y cifras: lo que guarda la historia clínica. */
function resumir(r: ResultadoPupilometria & { camara?: string }): ResultadoPupilometria & { camara?: string } {
  return r.realizado
    ? { realizado: true, camara: r.camara, duracion_s: r.duracion_s, secciones: r.secciones }
    : { realizado: false, motivo: r.motivo };
}

interface Props {
  solicitud: number;
  cancelacion: number;
  room: VideoEngine | null;
  enviarEstado: (estado: EstadoPaciente) => void;
  enviarResultado: (resultado: ResultadoPupilometria) => void;
}

export const PupilometriaPaciente = ({ solicitud, cancelacion, room, enviarEstado, enviarResultado }: Props) => {
  const corriendoRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  // Las funciones y la sala cambian de identidad entre renders; la prueba usa siempre las últimas
  const actualRef = useRef({ room, enviarEstado, enviarResultado });
  actualRef.current = { room, enviarEstado, enviarResultado };

  useEffect(() => {
    if (cancelacion > 0) abortRef.current?.abort();
  }, [cancelacion]);

  useEffect(() => {
    if (solicitud === 0) return;
    if (corriendoRef.current) {
      // Ya está en pantalla: solo se le confirma al médico
      actualRef.current.enviarEstado('recibida');
      return;
    }
    corriendoRef.current = true;
    const control = new AbortController();
    abortRef.current = control;
    void correr(control.signal).finally(() => {
      corriendoRef.current = false;
      if (abortRef.current === control) abortRef.current = null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solicitud]);

  async function correr(senal: AbortSignal) {
    const a = () => actualRef.current;
    a().enviarEstado('recibida');
    let m: Modulos;
    try {
      m = await cargarModulos();
    } catch (error) {
      console.error('[pupilometria] No cargó la prueba:', error);
      a().enviarResultado({ realizado: false, motivo: 'No se pudo cargar la prueba en el celular del paciente.' });
      return;
    }
    if (senal.aborted) {
      a().enviarEstado('cancelada');
      return;
    }

    const ui = m.ojos.montarPruebaOjos(document.body);
    ui.guia = m.guia;
    try {
      ui.paso.textContent = 'Pedida por tu médico';
      ui.titulo.textContent = 'Prueba de tus pupilas';
      ui.indicacion.textContent =
        'Tu médico te pidió una prueba corta de tus pupilas, guiada por voz (menos de un minuto). ' +
        'Mientras dura, el médico te oye pero no te ve. Sube el volumen y toca Empezar.';
      ui.inicio.hidden = false;
      const empezo = await esperarToque(ui.inicio, m.guia, senal);
      ui.inicio.hidden = true;
      if (!empezo) {
        a().enviarEstado('cancelada');
        return;
      }
      a().enviarEstado('en-curso');

      const sala = a().room;
      let soltada = false;
      try {
        soltada = (await sala?.soltarCamara?.()) ?? false;
      } catch (error) {
        console.warn('[pupilometria] No se pudo soltar la cámara de la llamada:', error);
      }

      let resultado: (ResultadoPupilometria & { camara?: string }) | null;
      try {
        for (;;) {
          try {
            resultado = await m.ojos.examenPupilas(ui);
            break;
          } catch (error: any) {
            if (error?.name !== 'NotAllowedError' && error?.name !== 'PermissionDeniedError') {
              console.error('[pupilometria] Error en la prueba:', error);
              resultado = { realizado: false, motivo: `Error inesperado (${error?.message || 'sin detalle'}).` };
              break;
            }
            // Cámara negada: se le explica cómo permitirla; el médico puede cancelar
            a().enviarEstado('camara-negada');
            ui.titulo.textContent = 'Necesitamos tu cámara';
            ui.indicacion.textContent =
              'La prueba usa la cámara. Toca el candado junto a la dirección de la página, permite la cámara y vuelve a intentarlo.';
            ui.estado.textContent = '';
            ui.reintentar.hidden = false;
            void m.guia.decir('camara');
            const otraVez = await esperarToque(ui.reintentar, null, senal);
            ui.reintentar.hidden = true;
            if (!otraVez) {
              resultado = null; // el médico la canceló: no se guarda nada
              break;
            }
            a().enviarEstado('en-curso');
          }
        }
      } finally {
        if (soltada) {
          await a().room?.recuperarCamara?.().catch((error) => {
            console.error('[pupilometria] No se pudo recuperar la cámara de la llamada:', error);
          });
        }
      }

      if (!resultado) {
        a().enviarEstado('cancelada');
        return;
      }
      a().enviarResultado(resumir(resultado));
      ui.titulo.textContent = 'Listo';
      ui.indicacion.textContent = 'Ya vuelves con tu médico.';
      ui.estado.textContent = '';
      await m.guia.decir('pupilas-fin');
    } finally {
      m.guia.apagar();
      ui.quitar();
    }
  }

  return null;
};
