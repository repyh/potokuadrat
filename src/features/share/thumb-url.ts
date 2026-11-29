export type ShareThumbMode = "clean" | "raw";

/** Maps the share's effective strip-metadata policy to the thumbnail cache-isolation key. */
export function resolveShareThumbMode(stripMetadata: boolean): ShareThumbMode {
  return stripMetadata ? "clean" : "raw";
}

/** Builds a share thumbnail URL isolated by width and effective metadata mode. */
export function buildShareThumbUrl(
  slug: string,
  photoId: string,
  width: number,
  stripMetadata: boolean,
): string {
  const mode = resolveShareThumbMode(stripMetadata);
  return `/s/${encodeURIComponent(slug)}/thumb/${encodeURIComponent(photoId)}?w=${width}&m=${mode}`;
}

/** Builds a responsive `srcSet` string for share thumbnails. */
export function buildShareThumbSrcSet(
  slug: string,
  photoId: string,
  stripMetadata: boolean,
  widths: readonly number[] = [400, 800],
): string {
  return widths
    .map((width) => `${buildShareThumbUrl(slug, photoId, width, stripMetadata)} ${width}w`)
    .join(", ");
}
