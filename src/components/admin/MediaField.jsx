import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Replace, Trash2 } from "lucide-react";
import { SafeImage } from "../SafeImage.jsx";
import { Btn, Notice, inputCls } from "./ui.jsx";
import { uploadExperienceImage, pathFromUrl } from "../../lib/mediaUpload.js";

function Progress({ value }) {
  if (value === null) return null;
  return (
    <div role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress" className="h-2 overflow-hidden rounded-full bg-forest-800/10">
      <div className="h-full rounded-full bg-gold-400 transition-all" style={{ width: `${value}%` }} />
    </div>
  );
}

/**
 * Poster + gallery editor. `track` records storage paths: `uploaded` (new,
 * deleted again if the editor is cancelled) and `replaced` (old files, deleted
 * only after the experience is saved).
 */
export function MediaField({ experienceId, idReady, poster, posterAlt, gallery, onChange, track }) {
  const posterInput = useRef(null);
  const galleryInput = useRef(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);

  async function upload(file) {
    const res = await uploadExperienceImage(experienceId, file, setProgress);
    setProgress(null);
    if (res.error) { setError(res.error); return null; }
    track.uploaded.push(res.path);
    return res;
  }

  async function onPoster(ev) {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    setError(null);
    const res = await upload(file);
    if (!res) return;
    const old = pathFromUrl(poster);
    if (old) track.replaced.push(old);
    onChange({ poster: res.url, posterPath: res.path });
  }
  function removePoster() {
    const old = pathFromUrl(poster);
    if (old) track.replaced.push(old);
    onChange({ poster: "", posterPath: "" });
  }
  async function onGallery(ev) {
    const files = [...(ev.target.files ?? [])];
    ev.target.value = "";
    setError(null);
    const room = 12 - gallery.length;
    if (files.length > room) setError(`The gallery holds up to 12 images. Only the first ${room} will be added.`);
    const next = [...gallery];
    for (const f of files.slice(0, Math.max(room, 0))) {
      const res = await upload(f);
      if (res) next.push({ src: res.url, alt: "" });
    }
    onChange({ gallery: next });
  }
  const move = (i, d) => { const n = [...gallery]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; onChange({ gallery: n }); };
  const dropAt = (i) => { const old = pathFromUrl(gallery[i].src); if (old) track.replaced.push(old); onChange({ gallery: gallery.filter((_, k) => k !== i) }); };
  const setAlt = (i, alt) => onChange({ gallery: gallery.map((g, k) => (k === i ? { ...g, alt } : g)) });

  return (
    <div className="space-y-6">
      {!idReady && <Notice tone="info">Enter a valid title (it creates the experience's ID) before adding images.</Notice>}
      <div>
        <p className="mb-2 text-sm font-semibold text-forest-800">Poster image</p>
        <div className="flex flex-wrap items-start gap-4">
          <div className="aspect-[4/5] w-32 shrink-0 overflow-hidden rounded-xl bg-forest-800/10">
            <SafeImage src={poster} alt={posterAlt || "Poster preview"} className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <input ref={posterInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={onPoster} className="sr-only" aria-label="Choose poster image" tabIndex={-1} />
            <div className="flex flex-wrap gap-2">
              <Btn tone="quiet" size="sm" disabled={!idReady || progress !== null} onClick={() => posterInput.current?.click()}>
                {poster ? <><Replace size={14} aria-hidden="true" /> Replace</> : <><ImagePlus size={14} aria-hidden="true" /> Upload poster</>}
              </Btn>
              {poster && <Btn tone="quiet" size="sm" onClick={removePoster}><Trash2 size={14} aria-hidden="true" /> Remove</Btn>}
            </div>
            <Progress value={progress} />
            <div>
              <label htmlFor="poster-alt" className="mb-1 block text-xs font-bold uppercase tracking-wider text-forest-700">Describe the image (alt text)</label>
              <input id="poster-alt" maxLength={200} value={posterAlt} onChange={(e) => onChange({ posterAlt: e.target.value })} className={inputCls()} placeholder="e.g. Turquoise water and palm trees at sunrise" />
            </div>
            <p className="text-xs text-forest-700">JPG, PNG or WebP. Images are resized to 1800px and converted to WebP before upload (max 5 MB after that). With no poster, the site shows a branded placeholder.</p>
          </div>
        </div>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-forest-800">Gallery ({gallery.length}/12)</p>
          <input ref={galleryInput} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={onGallery} className="sr-only" aria-label="Choose gallery images" tabIndex={-1} />
          <Btn tone="quiet" size="sm" disabled={!idReady || progress !== null || gallery.length >= 12} onClick={() => galleryInput.current?.click()}><ImagePlus size={14} aria-hidden="true" /> Add images</Btn>
        </div>
        <Progress value={progress} />
        {gallery.length === 0 ? <p className="rounded-xl border border-dashed border-forest-800/25 px-4 py-6 text-center text-sm text-forest-700">No gallery images yet.</p> : (
          <ul className="space-y-3">
            {gallery.map((g, i) => (
              <li key={`${g.src}-${i}`} className="flex items-start gap-3 rounded-xl border border-forest-800/10 p-2.5">
                <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-forest-800/10"><SafeImage src={g.src} alt={g.alt || "Gallery image"} className="h-full w-full object-cover" /></div>
                <div className="min-w-0 flex-1">
                  <label className="sr-only" htmlFor={`g-alt-${i}`}>Alt text for gallery image {i + 1}</label>
                  <input id={`g-alt-${i}`} maxLength={200} value={g.alt} onChange={(e) => setAlt(i, e.target.value)} placeholder="Describe this image" className={inputCls(!g.alt.trim())} />
                </div>
                <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move image ${i + 1} up`} className="rounded-full p-1.5 hover:bg-forest-800/10 disabled:opacity-30"><ArrowUp size={16} aria-hidden="true" /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === gallery.length - 1} aria-label={`Move image ${i + 1} down`} className="rounded-full p-1.5 hover:bg-forest-800/10 disabled:opacity-30"><ArrowDown size={16} aria-hidden="true" /></button>
                  <button type="button" onClick={() => dropAt(i)} aria-label={`Remove gallery image ${i + 1}`} className="rounded-full p-1.5 text-clay-700 hover:bg-clay-100"><Trash2 size={16} aria-hidden="true" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
