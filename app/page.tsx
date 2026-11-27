"use client";

import CreativeStudio from "./components/manga/CreativeStudio";
import { ArtistLevelProvider } from "./components/artist/ArtistLevelContext";

export default function Home() {
  return <ArtistLevelProvider><CreativeStudio /></ArtistLevelProvider>;
}
