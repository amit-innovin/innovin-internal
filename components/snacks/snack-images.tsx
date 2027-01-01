"use client";
import { useId, useState } from "react";
import { Check, Cookie, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useSnackImages } from "@/lib/queries";

// Dynamic snack thumbnail backed by /api/snacks/image (zero persisted image storage).
// Falls back to the Cookie icon (or hides cleanly when hideFallback is set) if no photo matches.
export function SnackThumb({
  name,
  index = 0,
  size = 40,
  radius = 20,
  hideFallback = false,
  emoji,
  bg,
}: {
  name: string;
  index?: number;
  size?: number;
  radius?: number;
  hideFallback?: boolean;
  // The admin's emoji shows until (or instead of) a photo; without one, a cookie.
  emoji?: string | null;
  bg?: string;
}) {
  const key = `${name}:${index}`;
  const [status, setStatus] = useState<{ key: string; state: "ok" | "err" } | null>(null);
  const loaded = status?.key === key && status.state === "ok";
  const failed = status?.key === key && status.state === "err";

  if (hideFallback && failed) return null;

  return (
    <span
      aria-hidden="true"
      style={{
        position: "relative",
        flex: "none",
        width: hideFallback && !loaded ? 0 : size,
        height: size,
        marginRight: hideFallback && loaded ? 6 : 0,
        borderRadius: radius,
        overflow: "hidden",
        background: hideFallback ? "transparent" : bg ?? "#FFF1C2",
        color: "#3D2E00",
        display: "inline-grid",
        placeItems: "center",
      }}
    >
      {!hideFallback && (emoji ? <span style={{ fontSize: Math.round(size * 0.54), lineHeight: 1 }}>{emoji}</span> : <Cookie size={Math.max(12, Math.round(size * 0.5))} />)}
      {!failed && (
        <img
          key={key}
          src={`/api/snacks/image?q=${encodeURIComponent(name)}&i=${index}`}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onLoad={() => setStatus({ key, state: "ok" })}
          onError={() => setStatus({ key, state: "err" })}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: loaded ? 1 : 0,
            transition: "opacity .18s ease",
          }}
        />
      )}
    </span>
  );
}

// Fetches possible images dynamically for a shelf item without storing images in the database.
export function SnackImagesSheet({
  itemName,
  shelfItems = [],
  selected = {},
  onPick,
  onClose,
}: {
  itemName: string;
  shelfItems?: { id: string; name: string }[];
  selected?: Record<string, { query: string; index: number }>;
  onPick?: (index: number, query: string, itemName: string) => void;
  onClose: () => void;
}) {
  const [activeItem, setActiveItem] = useState(itemName);
  const initialPick = selected[itemName.toLowerCase()];
  const [draft, setDraft] = useState(initialPick?.query || itemName);
  const [query, setQuery] = useState(initialPick?.query || itemName);
  const search = useSnackImages(query);
  const inputId = useId();
  const currentPick = selected[activeItem.toLowerCase()];

  const pickShelfItem = (name: string) => {
    const nextQuery = selected[name.toLowerCase()]?.query || name;
    setActiveItem(name);
    setDraft(nextQuery);
    setQuery(nextQuery);
  };

  return (
    <Sheet open onClose={onClose} label={`Possible images for ${activeItem}`}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h2 className="m3-title" style={{ fontSize: 20, lineHeight: "26px" }}>
          Possible images
        </h2>
        <Button variant="text" onClick={onClose}>Close</Button>
      </div>

      {shelfItems.length > 1 && (
        <div role="group" aria-label="Shelf items" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {shelfItems.map((item) => {
            const pressed = item.name.toLowerCase() === activeItem.toLowerCase();
            return (
              <button
                key={item.id}
                type="button"
                className="m3a-chip"
                aria-pressed={pressed}
                style={{ minHeight: 36 }}
                onClick={() => pickShelfItem(item.name)}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      )}

      <form
        style={{ display: "flex", gap: 8, alignItems: "flex-end" }}
        onSubmit={(e) => {
          e.preventDefault();
          const next = draft.trim();
          if (next) setQuery(next);
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          <label htmlFor={inputId} className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>
            Snack name
          </label>
          <input
            id={inputId}
            name="q"
            maxLength={60}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. Roasted makhana"
            style={{
              width: "100%",
              minHeight: 48,
              borderRadius: 12,
              border: "1px solid var(--m3-outline)",
              padding: "0 12px",
              fontFamily: "inherit",
              fontSize: "max(1rem, 15px)",
              background: "var(--m3-surface)",
              boxSizing: "border-box",
            }}
          />
        </div>
        <Button type="submit" variant="tonal" disabled={!draft.trim() || search.isFetching} style={{ height: 48, flex: "none" }}>
          Fetch
        </Button>
      </form>

      {search.isPending || search.isFetching ? (
        <div aria-busy="true" aria-label="Searching snack images" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 10 }}>
          {[0, 1, 2].map((n) => (
            <div key={n} className="m3-skeleton" style={{ aspectRatio: "1 / 1", borderRadius: 16 }} />
          ))}
        </div>
      ) : search.isError ? (
        <div role="alert" className="m3-stack" style={{ gap: 8, alignItems: "flex-start" }}>
          <span className="m3-small" style={{ color: "var(--m3-error)" }}>{search.error.message}</span>
          <Button variant="outlined" onClick={() => search.refetch()}>Try again</Button>
        </div>
      ) : !search.data || search.data.images.length === 0 ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0", color: "var(--m3-on-surface-variant)" }}>
          <ImageIcon size={20} aria-hidden="true" />
          <span className="m3-small">No matching photos found for &ldquo;{query}&rdquo;. Try a shorter name.</span>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 10 }}>
          {search.data.images.map((img) => {
            const matchQuery = (currentPick?.query || activeItem).toLowerCase();
            const picked = (currentPick?.index ?? 0) === img.index && query.toLowerCase() === matchQuery;
            const cardInner = (
              <>
                <div style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", borderRadius: 12, overflow: "hidden", background: "var(--m3-surface-container)" }}>
                  <img
                    src={img.src}
                    alt={img.title}
                    width={140}
                    height={140}
                    loading="lazy"
                    decoding="async"
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                  {picked && (
                    <span
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        top: 6,
                        right: 6,
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        background: "var(--m3-primary)",
                        color: "#FFFFFF",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <Check size={14} strokeWidth={2.5} />
                    </span>
                  )}
                </div>
                <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%" }}>
                  {img.title}
                </span>
                <span style={{ fontSize: 11, color: "var(--m3-on-surface-variant)" }}>{img.source}</span>
              </>
            );
            return onPick ? (
              <button
                key={img.src}
                type="button"
                aria-pressed={picked}
                onClick={() => onPick(img.index, search.data.query, activeItem)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  padding: 8,
                  borderRadius: 16,
                  border: picked ? "2px solid var(--m3-primary)" : "1px solid var(--m3-outline-variant)",
                  background: "var(--m3-surface)",
                  cursor: "pointer",
                  textAlign: "left",
                  font: "inherit",
                  minWidth: 0,
                }}
              >
                {cardInner}
              </button>
            ) : (
              <figure key={img.src} style={{ margin: 0, display: "flex", flexDirection: "column", gap: 6, padding: 8, borderRadius: 16, border: "1px solid var(--m3-outline-variant)", minWidth: 0 }}>
                {cardInner}
              </figure>
            );
          })}
        </div>
      )}
      {onPick && <span className="m3-small">Photos come from a web image search and are not stored; the shelf keeps which one you chose.</span>}
    </Sheet>
  );
}
