// `kit cite`: does this paper exist, and was it retracted? Agents like to answer that from memory.
// Asks Crossref, OpenAlex, arXiv and doi.org, without keys. "We could not ask" is never reported as "not found".
import { ask, clean, line } from "./web.mjs";

// ---- comparing titles

const plain = (t) => clean(t).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/\s+/g, " ").trim();
/** How the title of a retracted paper is marked, and how the title of the notice about it starts. */
const GONE = /^\W*(retracted|withdrawn)\b[^:]{0,20}:\s*|\s*[([](retracted|withdrawn)\b[^)\]]*[)\]]\s*$/i;
const NOTICE = /^\W*(notice of )?(retraction|withdrawal)( notice)?( to| of)?\s*[:\u2012-\u2015-]+\s*|\s*[([]retraction of\b[^)\]]*[)\]]\s*$/i;
const bare = (t) => plain(t).replace(GONE, "").replace(NOTICE, "");
const wordsOf = (t) => bare(t).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const key = (t) => wordsOf(t).join("");

/** The same title, or the part before the colon when that is long enough to mean one paper. */
function same(asked, found) {
  if (!key(asked)) return false;
  return key(asked) === key(found) || (wordsOf(asked).length >= 3 && key(asked) === key(bare(found).split(/[:?]\s/)[0]));
}

/** How alike two titles are, from 0 to 1. From 0.5 it is worth mentioning. */
function alike(a, b) {
  const x = new Set(wordsOf(a)), y = new Set(wordsOf(b));
  const both = [...x].filter((w) => y.has(w)).length, least = Math.min(x.size, y.size);
  return least < 3 ? 0 : Math.max(both / (x.size + y.size - both), both / least >= 0.75 ? 0.5 : 0);
}

// ---- one shape for every source: { from, title, authors, year, venue, doi, link, cited, gone }

const fromCrossref = (m) => ({
  from: "Crossref", title: plain(m.title?.[0] ?? m.title),
  authors: (m.author ?? []).map((a) => a.literal ?? a.name ?? [a.given, a.family].filter(Boolean).join(" ")),
  year: m.issued?.["date-parts"]?.[0]?.[0], venue: [m["container-title"]].flat()[0] || m.publisher,
  doi: m.DOI?.toLowerCase(), link: `https://doi.org/${m.DOI}`,
  gone: (m["updated-by"] ?? []).some((u) => /^(retraction|withdrawal|removal)$/i.test(u.type)) || GONE.test(plain(m.title?.[0])),
});
const fromOpenAlex = (w) => ({
  from: "OpenAlex", title: plain(w.title), authors: (w.authorships ?? []).map((a) => a.author?.display_name),
  year: w.publication_year, venue: w.primary_location?.source?.display_name,
  doi: w.doi?.replace(/^https?:\/\/doi\.org\//i, "").toLowerCase(), link: w.doi ?? w.primary_location?.landing_page_url ?? w.id,
  cited: w.cited_by_count ?? 0, gone: !!w.is_retracted || GONE.test(plain(w.title)),
});
const crossref = (doi) => ask(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);

// ---- what the agent reads

function about(p) {
  const names = p.authors.filter(Boolean).slice(0, 3).join(", ") || "unknown authors";
  const more = p.authors.length > 3 ? ` and ${p.authors.length - 3} more` : "", venue = p.venue ? `, ${line(p.venue, 120)}` : "";
  return `"${line(p.title)}" by ${line(names, 160)}${more}, ${line(p.year ?? "year unknown", 10)}${venue}. ${line(p.link, 200)}`;
}
const found = (p, note = "") => `FOUND${p.gone ? ", BUT RETRACTED. Don't rely on it" : ""}: ${about(p)}${note ? `\n${note}` : ""}`;
const unknown = (why) => `COULD NOT CHECK: ${why}. This says nothing about whether the paper exists.`;

/** An invented citation often carries a real id, so the words written next to an id have to fit the paper behind it. */
function fits(p, rest, note) {
  const wrote = [...new Set(wordsOf(rest))].filter((w) => w.length > 2 || /\d/.test(w));
  const has = new Set(wordsOf([p.title, p.authors.join(" "), p.year, p.venue].join(" ")));
  if (wrote.length < 3 || wrote.filter((w) => has.has(w)).length >= wrote.length / 2) return found(p, note);
  const gone = p.gone ? " That one is retracted." : "";
  return `CLOSEST, NOT A MATCH: that id is real but belongs to another paper: ${about(p)}${gone}\nYou wrote: ${line(rest, 200)}`;
}

// ---- the three ways to look a paper up

async function byDoi(doi, rest) {
  const c = await crossref(doi);
  if (c.body?.message) return fits(fromCrossref(c.body.message), rest);
  // Crossref knows only its own DOIs. Datasets and preprints are often elsewhere, and doi.org knows them all.
  const d = await ask(`https://doi.org/${encodeURI(doi)}`, { accept: "application/vnd.citationstyles.csl+json" });
  if (d.body?.title) {
    const p = fromCrossref({ ...d.body, title: [d.body.title], DOI: doi });
    return fits(p, rest, `Not checked for retraction: Crossref ${c.missing ? "has no record of it" : "did not answer"}.`);
  }
  if (d.missing) return `NOT FOUND: doi.org has no ${line(doi, 120)}.`;
  return unknown(`doi.org did not help: ${d.fail ?? "its answer has no title"}`);
}

async function byArxiv(id, rest) {
  const a = await ask(`https://arxiv.org/abs/${id}`, { text: true });
  if (a.missing) return `NOT FOUND: arXiv has no ${id}.`;
  const meta = (n) => [...(a.body ?? "").matchAll(new RegExp(`<meta name="citation_${n}" content="([^"]*)"`, "g"))].map((m) => plain(m[1]));
  if (!meta("title")[0]) return unknown(`arXiv did not help: ${a.fail ?? "its page could not be read"}`);
  const p = {
    title: meta("title")[0], authors: meta("author").map((n) => n.split(", ").reverse().join(" ")),
    year: meta("date")[0]?.slice(0, 4), venue: "arXiv", link: `https://arxiv.org/abs/${id}`,
    gone: /(paper|submission|article|manuscript) (has been|is|was) withdrawn/i.test(a.body),
  };
  const doi = meta("doi")[0], c = doi ? await crossref(doi) : {};
  if (c.body?.message) p.gone ||= fromCrossref(c.body.message).gone;
  if (p.gone || c.body) return fits(p, rest, "");
  return fits(p, rest, `Not checked for retraction: ${doi ? "Crossref did not answer" : "arXiv names no published version"}.`);
}

async function byTitle(title) {
  const words = plain(title).replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 300);
  const fields = "id,title,doi,publication_year,cited_by_count,is_retracted,authorships,primary_location";
  const [o, c] = await Promise.all([
    ask(`https://api.openalex.org/works?filter=title.search:${encodeURIComponent(words)}&per-page=10&select=${fields}`),
    ask(`https://api.crossref.org/works?query.title=${encodeURIComponent(words)}&rows=10`),
  ]);
  const all = [...(o.body?.results ?? []).map(fromOpenAlex), ...(c.body?.message?.items ?? []).map(fromCrossref)].filter((p) => p.title);
  const exact = all.filter((p) => same(title, p.title));
  // Replies to a retracted paper carry its title too, so the retracted and the most cited come first.
  const real = exact.filter((p) => !NOTICE.test(p.title)).sort((a, b) => b.gone - a.gone || (b.cited ?? 0) - (a.cited ?? 0));
  const p = real[0] ?? exact[0];
  if (p) {
    // One paper has several records, and often only one of them says it was retracted.
    p.gone = exact.some((x) => x.gone || NOTICE.test(x.title));
    let known = exact.some((x) => x.from === "Crossref");
    if (!p.gone && !known && p.doi && !p.doi.startsWith("10.48550/")) {
      const r = await crossref(p.doi);
      if (r.body?.message) { known = true; p.gone = fromCrossref(r.body.message).gone; }
    }
    return found(p, [
      wordsOf(title).length < 3 && "Many papers can share so short a title: check the authors and year, or give the full title.",
      !p.gone && !known && `Not checked for retraction: Crossref ${c.fail ? "did not answer" : "has no record of it"}.`,
    ].filter(Boolean).join("\n"));
  }
  const near = all.map((x) => ({ x, v: alike(title, x.title) })).filter((s) => s.v >= 0.5)
    .sort((a, b) => b.v - a.v || (b.x.cited ?? 0) - (a.x.cited ?? 0))[0]?.x;
  const down = [o.fail && `OpenAlex: ${o.fail}`, c.fail && `Crossref: ${c.fail}`].filter(Boolean).join("; ");
  if (down) return unknown(down) + (near ? `\nA similar title, not a match: ${about(near)}` : "");
  if (near) return `CLOSEST, NOT A MATCH: no paper has exactly this title. A similar one: ${about(near)}${near.gone ? " It is retracted." : ""}`;
  return "NOT FOUND in OpenAlex or Crossref. Books, talks and papers from the last days can be missing there.";
}

const ARXIV_ID = String.raw`(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?(?:\.pdf)?`;
/** An arXiv link or "arXiv:" with an id, an id by itself, or a new-style id between other words. */
const ARXIV = [
  new RegExp(String.raw`(?:arxiv\.org\/(?:abs|pdf|html)\/|10\.48550\/arxiv\.|\barxiv\s*:?\s*)${ARXIV_ID}`, "i"),
  new RegExp(`^${ARXIV_ID}$`, "i"),
  /(?<![\w./-])(\d{4}\.\d{4,5})(?:v\d+)?(?![\w/-]|\.\d)/,
];

/** A title, DOI, arXiv id or link, with or without other words around it. */
export async function cite(text) {
  const t = clean(text).replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!t) throw new Error("Say which paper: a title, DOI or arXiv id");
  const rest = (m) => t.replace(m, " ").replace(/https?:\/\/\S*|\b(doi|arxiv)\b\s*:?/gi, " ");
  const arxiv = ARXIV.map((re) => re.exec(t)).find(Boolean);
  if (arxiv) return byArxiv(arxiv[1], rest(arxiv[0]));
  const doi = /\b10\.\d{4,9}\/[^\s"<>]+/.exec(t);
  if (doi) {
    let id = doi[0].replace(/[.,;:'\]}]+$/, "");
    if (id.endsWith(")") && !id.includes("(")) id = id.slice(0, -1);
    return byDoi(id, rest(doi[0]));
  }
  if (/^https?:\/\/\S+$/.test(t)) return unknown("only doi.org and arxiv.org links can be looked up. Give the title instead");
  return byTitle(t);
}
