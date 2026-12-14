const relojPeru = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export const CONFIG = {
  // URL base del API en C# (ASP.NET Core) alojada en MonsterASP.NET
  API_BASE_URL: 'https://transporte-unab-api.runasp.net/api',
  REQUEST_TIMEOUT_MS: 20000,
  // Subir una imagen tarda más que una consulta normal.
  UPLOAD_TIMEOUT_MS: 60000,
  PREVENTIVE_INTERVAL_KM: 5000,
  // Foto del mantenimiento: la API acepta estos formatos y rechaza lo que pase de 2 MB.
  FOTO_MAX_MB: 2,
  FOTO_TIPOS: ['image/jpeg', 'image/png', 'image/webp'],
  // Raíz del servidor de la API, sin /api: las fotos se sirven en /fotos/<archivo>.
  get API_ORIGIN() {
    return this.API_BASE_URL.replace(/\/api\/?$/, '');
  },
  get REFERENCE_DATE() {
    return this.REFERENCE_DATETIME.slice(0, 10);
  },
  get REFERENCE_DATETIME() {
    return relojPeru.format(new Date()).replace(' ', 'T');
  },
};
