// Lecture, mesure et compression des traces GPX. Aucune dépendance au reste du site.

export const TAILLE_MAX_FICHIER = 15 * 1024 * 1024;
const POINTS_MAX = 4000;
const SEUIL_DENIVELE = 5; // mètres : en dessous, on considère que c'est du bruit GPS
const RAYON_TERRE = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function distance(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAYON_TERRE * Math.asin(Math.min(1, Math.sqrt(h)));
}

const balises = (el, nom) => Array.from(el.getElementsByTagNameNS("*", nom));

function lirePoint(el) {
  const lat = parseFloat(el.getAttribute("lat"));
  const lon = parseFloat(el.getAttribute("lon"));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  const ele = parseFloat(balises(el, "ele")[0]?.textContent);
  return { lat, lon, ele: Number.isFinite(ele) ? ele : null };
}

/** Complète les altitudes manquantes par interpolation ; null partout si trop peu d'altitudes. */
export function completerAltitudes(points) {
  const connus = points.flatMap((p, i) => (p.ele === null ? [] : [i]));
  if (connus.length < points.length / 2) {
    return points.map((p) => ({ ...p, ele: null }));
  }
  let k = 0;
  return points.map((p, i) => {
    if (p.ele !== null) return p;
    while (k < connus.length - 1 && connus[k + 1] < i) k++;
    const avant = connus[k];
    const apres = connus[Math.min(k + 1, connus.length - 1)];
    if (i <= avant) return { ...p, ele: points[avant].ele };
    if (apres <= i) return { ...p, ele: points[apres].ele };
    const t = (i - avant) / (apres - avant);
    return { ...p, ele: points[avant].ele * (1 - t) + points[apres].ele * t };
  });
}

/** Cumul des montées et descentes, en ignorant les inversions inférieures au seuil. */
export function denivele(altitudes, seuil = SEUIL_DENIVELE) {
  let plus = 0;
  let moins = 0;
  let base = altitudes[0];
  let extreme = altitudes[0];
  let sens = 0;
  for (const e of altitudes) {
    if (sens === 0) {
      if (Math.abs(e - base) >= seuil) {
        sens = Math.sign(e - base);
        extreme = e;
      }
    } else if ((e - extreme) * sens > 0) {
      extreme = e;
    } else if ((extreme - e) * sens >= seuil) {
      if (sens > 0) plus += extreme - base;
      else moins += base - extreme;
      base = extreme;
      extreme = e;
      sens = -sens;
    }
  }
  if (sens > 0) plus += extreme - base;
  if (sens < 0) moins += base - extreme;
  return { plus: Math.round(plus), moins: Math.round(moins) };
}

/** Douglas-Peucker en 3D, pour garder le tracé et les sommets du profil. */
export function simplifier(points, max = POINTS_MAX) {
  if (points.length <= 2) return points;
  const k = Math.cos(rad(points[0].lat));
  const m = (Math.PI / 180) * RAYON_TERRE;
  const xyz = points.map((p) => [p.lon * m * k, p.lat * m, p.ele ?? 0]);
  for (let tolerance = 2; ; tolerance *= 1.6) {
    const garde = new Uint8Array(points.length);
    garde[0] = garde[points.length - 1] = 1;
    const pile = [[0, points.length - 1]];
    while (pile.length) {
      const [i, j] = pile.pop();
      const [a, b] = [xyz[i], xyz[j]];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      let pire = -1;
      let indice = -1;
      for (let n = i + 1; n < j; n++) {
        const v = [xyz[n][0] - a[0], xyz[n][1] - a[1], xyz[n][2] - a[2]];
        const t = l2 ? Math.max(0, Math.min(1, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l2)) : 0;
        const e = (v[0] - t * d[0]) ** 2 + (v[1] - t * d[1]) ** 2 + (v[2] - t * d[2]) ** 2;
        if (e > pire) [pire, indice] = [e, n];
      }
      if (pire > tolerance ** 2) {
        garde[indice] = 1;
        pile.push([i, indice], [indice, j]);
      }
    }
    const resultat = points.filter((_, n) => garde[n]);
    if (resultat.length <= max) return resultat;
  }
}

// --- Codage compact (principe « encoded polyline » : écarts successifs en base 64) ---

function coderEntier(n) {
  let v = n < 0 ? -2 * n - 1 : 2 * n;
  let s = "";
  while (v >= 32) {
    s += String.fromCharCode((v % 32) + 32 + 63);
    v = Math.floor(v / 32);
  }
  return s + String.fromCharCode(v + 63);
}

/** Points → texte. Le premier caractère indique la présence des altitudes (E) ou non (N). */
export function encoder(points) {
  const avecEle = points[0].ele !== null;
  let s = avecEle ? "E" : "N";
  let [pa, po, pe] = [0, 0, 0];
  for (const p of points) {
    const a = Math.round(p.lat * 1e5);
    const o = Math.round(p.lon * 1e5);
    s += coderEntier(a - pa) + coderEntier(o - po);
    [pa, po] = [a, o];
    if (avecEle) {
      const e = Math.round(p.ele);
      s += coderEntier(e - pe);
      pe = e;
    }
  }
  return s;
}

export function decoder(texte) {
  const avecEle = texte[0] === "E";
  let i = 1;
  const lire = () => {
    let v = 0;
    let poids = 1;
    for (;;) {
      const c = texte.charCodeAt(i++) - 63;
      if (Number.isNaN(c)) throw new Error("Trace illisible");
      v += (c % 32) * poids;
      if (c < 32) break;
      poids *= 32;
    }
    return v % 2 ? -(v + 1) / 2 : v / 2;
  };
  const points = [];
  let [a, o, e] = [0, 0, 0];
  while (i < texte.length) {
    a += lire();
    o += lire();
    if (avecEle) e += lire();
    points.push({ lat: a / 1e5, lon: o / 1e5, ele: avecEle ? e : null });
  }
  return points;
}

/** Identifiant court d'un tracé : deux copies du même tracé ont la même clé (hachage cyrb53). */
export function cleTrace(trace) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < trace.length; i++) {
    const c = trace.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

/**
 * Lit un fichier GPX et renvoie { nom, distance, dplus, dmoins, trace }.
 * Seules les positions et altitudes sont conservées : ni horaires, ni capteurs.
 */
export function lireGpx(xml, Analyseur = globalThis.DOMParser) {
  let doc;
  try {
    doc = new Analyseur().parseFromString(xml, "application/xml");
  } catch {
    throw new Error("Ce fichier n'est pas un GPX lisible.");
  }
  if (!doc?.documentElement || doc.documentElement.localName !== "gpx") {
    throw new Error("Ce fichier n'est pas un GPX lisible.");
  }
  let segments = balises(doc, "trkseg").map((s) => balises(s, "trkpt"));
  if (!segments.some((s) => s.length)) {
    segments = balises(doc, "rte").map((r) => balises(r, "rtept"));
  }
  segments = segments.map((s) => s.map(lirePoint).filter(Boolean)).filter((s) => s.length > 1);
  if (!segments.length) {
    throw new Error("Ce GPX ne contient aucune trace (seulement des points isolés, ou rien).");
  }
  let metres = 0;
  for (const s of segments) for (let i = 1; i < s.length; i++) metres += distance(s[i - 1], s[i]);
  if (metres < 100) throw new Error("Cette trace fait moins de 100 mètres.");

  const points = completerAltitudes(segments.flat());
  const d = points[0].ele === null ? null : denivele(points.map((p) => p.ele));
  const conteneur = balises(doc, "trk")[0] ?? balises(doc, "rte")[0];
  const nom =
    Array.from(conteneur.childNodes).find((n) => n.localName === "name")?.textContent.trim() ?? "";
  return {
    nom: nom.slice(0, 80),
    distance: Math.round(metres),
    dplus: d?.plus ?? null,
    dmoins: d?.moins ?? null,
    trace: encoder(simplifier(points)),
  };
}

const echapper = (s) =>
  s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);

/** Recrée un GPX téléchargeable à partir d'une trace stockée. */
export function versGpx(nom, trace) {
  const pts = decoder(trace)
    .map(
      (p) =>
        `<trkpt lat="${p.lat.toFixed(5)}" lon="${p.lon.toFixed(5)}">` +
        (p.ele === null ? "" : `<ele>${p.ele}</ele>`) +
        "</trkpt>",
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Traces de trails" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${echapper(nom)}</name><trkseg>
${pts}
</trkseg></trk>
</gpx>
`;
}
