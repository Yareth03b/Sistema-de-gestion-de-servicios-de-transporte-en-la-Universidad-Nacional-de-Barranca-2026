import { CONFIG } from '../config.js?v=14';
import { api } from '../api.js?v=14';
import { tablaDatos, mostrarErrorFormulario, esBus, formatDateES, formatSpaceInt, openModal, showToast, escapeHtml } from '../utils.js?v=14';

// Avisa antes de enviar. La API vuelve a validar: es ella la que decide.
export function validarFoto(archivo) {
  if (!archivo) return null;
  if (!CONFIG.FOTO_TIPOS.includes(archivo.type)) return 'La foto debe ser JPG, PNG o WEBP.';
  if (archivo.size > CONFIG.FOTO_MAX_MB * 1024 * 1024) return `La foto no puede pesar más de ${CONFIG.FOTO_MAX_MB} MB.`;
  return null;
}

// `foto` puede traer una imagen subida (/fotos/...), un enlace externo, o una referencia suelta de
// los registros viejos (p. ej. «fotos/mantenimiento/frenos.jpg»), que no apunta a ningún archivo servido.
// Devuelve null en ese último caso: la tabla muestra el texto tal cual en vez de un enlace roto.
export function urlFoto(foto) {
  if (!foto) return null;
  if (/^https?:\/\//i.test(foto)) return foto;
  return foto.startsWith('/') ? CONFIG.API_ORIGIN + foto : null;
}

// Ficha de un mantenimiento: se abre con doble clic en su fila. Muestra los datos y la foto,
// y deja cambiarla o quitarla. Los campos no se editan: la API todavía no tiene cómo hacerlo.
export function abrirDetalle(m, container) {
  const url = urlFoto(m.foto);
  const dato = (titulo, valor) => `<div><dt>${titulo}</dt><dd>${valor}</dd></div>`;
  openModal({
    title: 'Mantenimiento · ' + m.placa,
    bodyHtml: `
      <dl class="detalle-resumen">
        ${dato('Unidad', `<span class="plate-badge">${escapeHtml(m.placa)}</span>`)}
        ${dato('Tipo', `<span class="pill ${m.tipo === 'Correctivo' ? 'pill-urgent' : 'pill-info'}">${escapeHtml(m.tipo)}</span>`)}
        ${dato('Kilometraje', formatSpaceInt(m.km) + ' km')}
        ${dato('Ingreso al taller', formatDateES(m.fecha))}
        ${dato('Salida', m.abierto ? 'Sigue en taller' : formatDateES(m.fecha_salida))}
        ${dato('Días en taller', formatSpaceInt(m.dias_en_taller))}
      </dl>
      <div class="detalle-bloque">
        <span class="field-label">Detalle del trabajo realizado</span>
        <p class="detalle-texto">${escapeHtml(m.detalle || 'Sin detalle registrado.')}</p>
      </div>
      <div class="detalle-bloque">
        <span class="field-label">Foto</span>
        ${url
          ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">
               <img class="detalle-foto" src="${escapeHtml(url)}" alt="Foto del mantenimiento de ${escapeHtml(m.placa)}">
             </a>`
          : `<p class="detalle-texto">${m.foto ? escapeHtml(m.foto) : 'Sin foto.'}</p>`}
      </div>
      <div class="field-group">
        <label class="field-label" for="det-foto">${m.foto ? 'Cambiar la foto' : 'Agregar una foto'}</label>
        <input class="input" type="file" id="det-foto" accept="${CONFIG.FOTO_TIPOS.join(',')}" />
        <p class="card-meta">JPG, PNG o WEBP, hasta ${CONFIG.FOTO_MAX_MB} MB.</p>
      </div>
      <div class="modal-actions">
        ${m.foto ? '<button type="button" class="btn btn-outline" data-det-quitar>Quitar foto</button>' : ''}
        ${m.abierto ? '' : '<button type="button" class="btn btn-outline" data-det-deshacer>Deshacer salida</button>'}
        <button type="button" class="btn btn-primary" data-det-salida>${m.abierto ? 'Salió del taller' : 'Corregir salida'}</button>
      </div>
    `,
    onMount(close) {
      const refrescar = () => container.dispatchEvent(new Event('actualizar-vista', { bubbles: true }));
      const entrada = document.getElementById('det-foto');

      entrada.onchange = async () => {
        const archivo = entrada.files[0];
        const error = validarFoto(archivo);
        if (error) { showToast(error, 'error'); entrada.value = ''; return; }
        entrada.disabled = true;
        try {
          await api.subirFotoMantenimiento(m.id_mantenimiento, archivo);
        } catch (err) { showToast(err.message, 'error'); entrada.disabled = false; entrada.value = ''; return; }
        showToast('Foto actualizada.', 'success');
        close();
        refrescar();
      };

      document.querySelector('[data-det-quitar]')?.addEventListener('click', async (e) => {
        if (!window.confirm('¿Quitar la foto de este mantenimiento?')) return;
        e.target.disabled = true;
        try {
          await api.quitarFotoMantenimiento(m.id_mantenimiento);
        } catch (err) { showToast(err.message, 'error'); e.target.disabled = false; return; }
        showToast('Foto quitada.', 'success');
        close();
        refrescar();
      });

      document.querySelector('[data-det-deshacer]')?.addEventListener('click', async (e) => {
        if (!window.confirm('¿Deshacer la salida y volver a dejar el bus en taller?')) return;
        e.target.disabled = true;
        try {
          await api.deshacerSalida(m.id_mantenimiento);
        } catch (err) { showToast(err.message, 'error'); e.target.disabled = false; return; }
        close();
        refrescar();
      });

      document.querySelector('[data-det-salida]').addEventListener('click', () => {
        close();
        abrirSalida(m, container);
      });
    },
  });
}

// Solo al faltar el endpoint: calcula las distancias con el último preventivo por fecha.
export function proximosPorKilometraje(unidades, mants) {
  const ultimos = new Map();
  for (const m of mants) {
    const previo = ultimos.get(m.id_unidad);
    if (m.tipo === 'Preventivo' && (!previo || m.fecha > previo.fecha || (m.fecha === previo.fecha && m.km > previo.km))) {
      ultimos.set(m.id_unidad, m);
    }
  }
  return unidades.filter(u => u.activo && esBus(u)).map(u => {
    const km = ultimos.get(u.id_unidad)?.km;
    const avance = km != null && u.km_actual >= km ? u.km_actual - km : null;
    return { id_unidad: u.id_unidad, placa: u.placa, km_actual: u.km_actual, km_ultimo_preventivo: km,
      km_desde_preventivo: avance, km_faltantes: avance == null ? null : CONFIG.PREVENTIVE_INTERVAL_KM - avance,
      dias_estimados: null };
  });
}

export async function renderMantenimiento(container, searchQuery = '', param, { filtros = {} } = {}) {
  const [mants, unidades, previstos] = await Promise.all([api.getMantenimientos(), api.getUnidades(), api.getProximosMantenimientos()]);
  const proximos = previstos ?? proximosPorKilometraje(unidades, mants);
  let filterTipo = filtros['mant-tipo'] ?? 'all';

  const paint = () => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = mants.filter((m) => {
      const mT = filterTipo === 'all' || m.tipo === filterTipo;
      const mQ = !q || m.placa.toLowerCase().includes(q) || (m.detalle || '').toLowerCase().includes(q);
      return mT && mQ;
    });

    if (!container.isConnected) return;

    container.innerHTML = `
      <section class="card">
        <h2 class="card-title">Próximos mantenimientos</h2>
        <p class="card-meta">Se avisa cada 5 000 km desde el último mantenimiento preventivo.</p>
        ${tablaDatos(['Bus', 'Último preventivo (km)', 'Km actual', 'Avance (km)', 'Faltan (km)', 'Días estimados'],
          proximos.filter(p => p.placa.toLowerCase().includes(q)).map(p => [p.placa, formatSpaceInt(p.km_ultimo_preventivo),
            formatSpaceInt(p.km_actual), formatSpaceInt(p.km_desde_preventivo), formatSpaceInt(p.km_faltantes), formatSpaceInt(p.dias_estimados)]))}
      </section>
      <section class="card">
        <h2 class="card-title">Ingresos y salidas del taller</h2>
        <div class="filters-bar">
          <div class="field-group">
            <label class="field-label" for="mant-tipo">Tipo</label>
            <select id="mant-tipo" class="select">
              <option value="all">Todos</option>
              <option value="Preventivo" ${filterTipo === 'Preventivo' ? 'selected' : ''}>Preventivo</option>
              <option value="Predictivo" ${filterTipo === 'Predictivo' ? 'selected' : ''}>Predictivo</option>
              <option value="Correctivo" ${filterTipo === 'Correctivo' ? 'selected' : ''}>Correctivo</option>
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>INGRESO</th><th>SALIDA</th><th>DÍAS EN TALLER</th>
                <th>UNIDAD</th>
                <th>TIPO</th>
                <th class="num-right">KILOMETRAJE</th>
                <th>DETALLE</th><th>FOTO</th><th></th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map((m) => `
                <tr class="fila-detalle" tabindex="0" data-detalle="${m.id_mantenimiento}"
                    title="Doble clic para ver la ficha del mantenimiento">
                  <td>${formatDateES(m.fecha)}</td><td>${m.abierto ? "En taller" : formatDateES(m.fecha_salida)}</td><td>${formatSpaceInt(m.dias_en_taller)}</td>
                  <td><span class="plate-badge">${escapeHtml(m.placa)}</span></td>
                  <td><span class="pill ${m.tipo === 'Correctivo' ? 'pill-urgent' : 'pill-info'}">${escapeHtml(m.tipo)}</span></td>
                  <td class="num-right">${formatSpaceInt(m.km)} km</td>
                  <td>${escapeHtml(m.detalle || '-')}</td>
                  <td>${urlFoto(m.foto)
                    ? `<a class="btn-link" href="${escapeHtml(urlFoto(m.foto))}" target="_blank" rel="noopener">Ver foto</a>`
                    : escapeHtml(m.foto || '—')}</td>
                  <td><button class="btn-link" data-salida="${m.id_mantenimiento}">${m.abierto ? 'Salió del taller' : 'Corregir salida'}</button>
                    ${m.abierto ? '' : `<button class="btn-link" data-deshacer="${m.id_mantenimiento}">Deshacer salida</button>`}</td>
                </tr>
              `).join('') || '<tr><td colspan="9">Sin registros para mostrar.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="table-footer"><span>Mostrando ${filtered.length} registros de mantenimiento</span></div>
      </section>
    `;

    // Doble clic en la fila abre su ficha. Enter hace lo mismo, para quien no use el ratón.
    container.querySelectorAll('[data-detalle]').forEach(fila => {
      const abrir = () => abrirDetalle(mants.find(m => m.id_mantenimiento === Number(fila.dataset.detalle)), container);
      fila.ondblclick = (e) => { if (!e.target.closest('button, a')) abrir(); };
      fila.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.target.closest('button, a')) { e.preventDefault(); abrir(); }
      };
    });

    container.querySelectorAll('[data-salida]').forEach(btn => {
      btn.onclick = () => abrirSalida(mants.find(m => m.id_mantenimiento === Number(btn.dataset.salida)), container);
    });
    container.querySelectorAll('[data-deshacer]').forEach(btn => {
      btn.onclick = async () => {
        if (!window.confirm('¿Deshacer la salida y volver a dejar el bus en taller?')) return;
        btn.disabled = true;
        try {
          await api.deshacerSalida(Number(btn.dataset.deshacer));
          container.dispatchEvent(new Event('actualizar-vista', { bubbles: true }));
        } catch (err) { showToast(err.message, 'error'); btn.disabled = false; }
      };
    });
    document.getElementById('mant-tipo').addEventListener('change', (e) => {
      filterTipo = e.target.value;
      paint();
    });
  };

  const openNuevoModal = () => {
    if (!unidades.some(esBus)) {
      showToast('Primero registra al menos un bus.', 'error');
      return;
    }
    const today = CONFIG.REFERENCE_DATE;
    openModal({
      title: 'Ingreso al taller',
      bodyHtml: `
        <form id="mant-form" class="form-grid-2">
          <div class="field-group">
            <label class="field-label">Unidad</label>
            <select name="id_unidad" class="select" required>
              ${unidades.filter(esBus).map((u) => `<option value="${u.id_unidad}">${escapeHtml(u.placa)} · ${escapeHtml(u.marca)}</option>`).join('')}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">Tipo</label>
            <select name="tipo" class="select" required>
              <option value="Preventivo">Preventivo</option>
              <option value="Predictivo">Predictivo</option>
              <option value="Correctivo">Correctivo</option>
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">Fecha</label>
            <input name="fecha" type="date" class="input" max="${today}" value="${today}" required />
          </div>
          <div class="field-group">
            <label class="field-label">Kilometraje</label>
            <input name="km" type="number" class="input" placeholder="Ej. 12500" required min="0" />
          </div>
          <div class="field-group" style="grid-column:1/-1;">
            <label class="field-label">Detalle del trabajo realizado</label>
            <textarea name="detalle" class="textarea" placeholder="Cambio de aceite, filtros, frenos..."></textarea>
          </div>
          <div class="field-group" style="grid-column:1/-1;">
            <label class="field-label" for="mant-foto">Foto (opcional)</label>
            <input class="input" type="file" id="mant-foto" name="foto" accept="${CONFIG.FOTO_TIPOS.join(',')}" />
            <p class="card-meta">JPG, PNG o WEBP, hasta ${CONFIG.FOTO_MAX_MB} MB.</p>
          </div>
          <p class="field-error hidden" role="alert"></p>
          <div class="modal-actions" style="grid-column:1/-1;">
            <button type="submit" class="btn btn-primary">Registrar ingreso</button>
          </div>
        </form>
      `,
      onMount(close) {
        document.getElementById('mant-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const guardar = e.target.querySelector('[type=submit]');
          const foto = document.getElementById('mant-foto').files[0] || null;
          const errorFoto = validarFoto(foto);
          if (errorFoto) return mostrarErrorFormulario(e.target, new Error(errorFoto), 'foto');
          guardar.disabled = true;
          let creado;
          try {
            creado = await api.saveMantenimiento({
              id_unidad: Number(fd.get('id_unidad')),
              tipo: fd.get('tipo'),
              fecha: fd.get('fecha'),
              km: Number(fd.get('km')),
              detalle: fd.get('detalle').trim(),
              foto: null,
            });
          } catch (err) {
            mostrarErrorFormulario(e.target, err);
            guardar.disabled = false;
            return;
          }
          // El mantenimiento ya quedó guardado: si la foto falla, se avisa pero no se pierde el registro.
          if (foto) {
            try {
              await api.subirFotoMantenimiento(creado.id_mantenimiento, foto);
            } catch (err) {
              showToast('Se registró el mantenimiento, pero la foto no se pudo subir: ' + err.message, 'error');
              close();
              container.dispatchEvent(new Event('actualizar-vista', { bubbles: true }));
              return;
            }
          }
          showToast('Mantenimiento registrado.', 'success');
          close();
          container.dispatchEvent(new Event('actualizar-vista', { bubbles: true }));
        });
      },
    });
  };

  paint();
  return { onPrimaryAction: openNuevoModal };
}

export function abrirSalida(mantenimiento, container) {
  const corregir = Boolean(mantenimiento.fecha_salida);
  openModal({
    title: (corregir ? 'Corregir salida' : 'Salió del taller') + ' · ' + mantenimiento.placa,
    bodyHtml: `<form id="salida-form">
      <div class="field-group"><label class="field-label">Fecha de salida</label>
        <input class="input" type="date" name="fecha_salida" min="${mantenimiento.fecha}" max="${CONFIG.REFERENCE_DATE}"
          value="${mantenimiento.fecha_salida || CONFIG.REFERENCE_DATE}" required></div>
      <p class="field-error hidden" role="alert"></p>
      <div class="modal-actions"><button class="btn btn-outline" type="button" data-cancelar>Cancelar</button>
        <button class="btn btn-primary" type="submit">${corregir ? 'Corregir fecha' : 'Registrar salida'}</button></div></form>`,
    onMount(close) {
      document.getElementById('salida-form').onsubmit = async e => {
        e.preventDefault();
        const form = e.target;
        if (corregir && !window.confirm('¿Confirmar la corrección de la fecha de salida?')) return;
        const guardar = form.querySelector('[type=submit]');
        guardar.disabled = true;
        try {
          await api.guardarSalida(mantenimiento.id_mantenimiento, form.elements.fecha_salida.value, corregir);
          close();
          showToast('Salida guardada.', 'success');
          container.dispatchEvent(new Event('actualizar-vista', { bubbles: true }));
        } catch (err) {
          mostrarErrorFormulario(form, err);
          guardar.disabled = false;
        }
      };
    },
  });
}
