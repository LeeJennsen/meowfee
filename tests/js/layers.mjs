// Where the hexagonal layers live, for the tests.
const base = new URL("../../src/meowfee/static/js/", import.meta.url);
export const js = (p) => import(new URL(p, base).href);
