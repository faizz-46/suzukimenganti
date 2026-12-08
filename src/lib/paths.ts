const base = import.meta.env.BASE_URL.replace(/\/$/, '');
export const href = (path = '/') => `${base}${path}`;
export const vehiclePath = (id: string) => `/mobil/${id}/`;
export const promotionPath = (id: string) => `/promo/${id}/`;
export const articlePath = (id: string) => `/artikel/${id}/`;
