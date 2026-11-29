import type { Metadata } from "next";

import { AlbumsView } from "@/features/admin/albums-view";
import { getAlbumService } from "@/server/albums/runtime";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "Albums — Potokuadrat",
};

export default async function AdminAlbumsPage() {
  const session = await requireUser();
  const albums = await getAlbumService().list({
    userId: session.user.id,
    role: session.user.role,
  });

  return <AlbumsView albums={albums} now={new Date().getTime()} />;
}
