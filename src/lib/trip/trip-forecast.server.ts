/**
 * Server entry for the trip forecast. The createServerFn itself lives in
 * forecast-fn.ts so the Pack page can call it; this module is the server-side
 * name the spec asked for.
 */
export { getTripForecast } from "./forecast-fn.ts";
