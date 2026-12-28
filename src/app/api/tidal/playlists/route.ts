import { NextResponse } from "next/server";
import { errorText } from "@/lib/i18n/error";
import { requestT } from "@/lib/i18n/server";
import { listMyTidalPlaylists } from "@/lib/tidal-playlist";

export async function GET(request: Request) {
  const t = requestT(request);
  try {
    const playlists = await listMyTidalPlaylists();
    return NextResponse.json({ playlists });
  } catch (error) {
    return NextResponse.json(
      { error: errorText(error, t, "api.tidal.playlistsFailed") },
      { status: 502 },
    );
  }
}
