// What an agent waits for in a mod's report: "jobs[name=refiner].state!=running", "gpus[0].mem<20", "level!=ok".
const SIGNS = { "=": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b };
const FIELD = "[^\\s.[\\]=!<>]+", CONDITION = new RegExp(`^\\s*(${FIELD}(?:\\.${FIELD}|\\[[^\\]]+\\])*)\\s*(!=|<=|>=|=|<|>)\\s*(.*?)\\s*$`);

/** Reads one condition: { field, holds(report) }. `holds` is null as long as the report doesn't have the field. */
export function condition(text) {
  const [, field, sign, value] = CONDITION.exec(text) ?? [], number = Number(value);
  if (!field || !value || (/[<>]/.test(sign) && Number.isNaN(number))) throw new Error(`"${text}" is no condition. Like: "level!=ok", "gpus[0].mem<20", "jobs[name=refiner].state!=running"`);
  const steps = [...field.matchAll(/\[([^\]=]+)(?:=([^\]]*))?\]|([^.[\]]+)/g)].map(([, inside, is, key]) => ({ key: key ?? inside, is }));
  const own = (o, k) => (o !== null && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);
  return {
    field,
    holds({ level, text: said, data }) {
      let at = { ...(data !== null && typeof data === "object" ? data : {}), level, text: said };
      for (const { key, is } of steps) at = is === undefined ? own(at, key) : Array.isArray(at) ? at.find((x) => String(own(x, key)) === is) : undefined;
      if (at === undefined || (at !== null && typeof at === "object")) return null;
      if (/[<>]/.test(sign)) return at === null || at === "" || Number.isNaN(Number(at)) ? null : SIGNS[sign](Number(at), number);
      return SIGNS[sign](String(at), value);
    },
  };
}

/** A report's numbers for an agent: of a long list only the last few, so what matters fits. */
export const brief = (data) => JSON.stringify(data, (_, v) => (Array.isArray(v) && v.length > 40 ? [`${v.length - 5} older ones left out`, ...v.slice(-5)] : v)).slice(0, 6000);
