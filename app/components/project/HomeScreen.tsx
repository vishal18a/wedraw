"use client";

import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faVolume, faXmark } from "@fortawesome/free-solid-svg-icons";
const VIDEO_PLAYBACK_RATE = 0.75;

function setVideoPlaybackRate(video: HTMLVideoElement) {
  video.defaultPlaybackRate = VIDEO_PLAYBACK_RATE;
  video.playbackRate = VIDEO_PLAYBACK_RATE;
}

type HomeScreenProps = {
  onNewProject: () => void;
  onOpenProjects?: () => void;
  onResume?: () => void;
  onOpenGallery?: () => void;
};

export default function HomeScreen({
  onNewProject,
  onOpenProjects,
  onResume,
  onOpenGallery,
}: HomeScreenProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [playbackError, setPlaybackError] = useState("");

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const applyRate = () => setVideoPlaybackRate(video);
    applyRate();
    video.addEventListener("loadedmetadata", applyRate);
    return () => video.removeEventListener("loadedmetadata", applyRate);
  }, []);

  async function toggleSound() {
    const video = videoRef.current;
    if (!video) return;

    setVideoPlaybackRate(video);
    const enableSound = video.muted;
    video.muted = !enableSound;
    setSoundEnabled(enableSound);
    setPlaybackError("");

    try {
      await video.play();
    } catch {
      video.muted = true;
      setSoundEnabled(false);
      setPlaybackError("Unable to play the video. Please try again.");
    }
  }

  return (
    <main className="flex relative h-screen w-screen items-center justify-center  bg-white">

      <video
        ref={videoRef}
        src="/back.mp4"
        autoPlay
        muted={!soundEnabled}
        loop
        onLoadedMetadata={(event) => { event.currentTarget.playbackRate = 0.75; }}
        playsInline
        preload="auto"
        aria-hidden="true"
        className="fixed  h-screen w-screen object-cover"
      />
      <div className="fixed bottom-6 right-6 z-20 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={toggleSound}
          aria-label={soundEnabled ? "Mute background video" : "Enable background video sound"}
          aria-pressed={soundEnabled}
          className="rounded-xl border border-white/30 bg-white/40 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        >
          <FontAwesomeIcon icon={soundEnabled ? faVolume : faXmark}/>
      </button>
        {playbackError && <p role="alert" className="rounded-lg bg-black/70 px-3 py-2 text-sm text-white">{playbackError}</p>}
      </div>
      <div className="relative z-10 flex flex-col items-center gap-4">
      <button
        type="button"
        onClick={onNewProject}
        className="group  flex h-16 min-w-[254px] items-center  bg-black/50 justify-center gap-3 rounded-[18px] border border-gray-700 backdrop-blur-sm px-8 font-semibold text-white shadow-[0_0_34px_rgba(169,70,255,0.65)] transition duration-200 hover:scale-[1.03] hover:shadow-[0_0_44px_rgba(182,93,255,0.85)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          className="h-6 w-6"
        >
          <path
            d="M12 5v14M5 12h14"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span>New Project</span>
      </button>
      {onOpenProjects && <button type="button" onClick={onOpenProjects} className="rounded-xl border border-violet-400/50 bg-violet-950/80 px-6 py-3 text-sm font-medium text-violet-100 backdrop-blur-sm transition hover:bg-violet-800/70">Saved Projects</button>}
      {onOpenGallery && <button type="button" onClick={onOpenGallery} className="rounded-xl border border-gray-700 bg-black/50 px-6 py-3 text-sm text-violet-100 transition ">Your Gallery</button>}
      {onResume && <button type="button" onClick={onResume} className="rounded-xl border border-gray-700 bg-black/50 px-6 py-3 text-sm text-violet-100 backdrop-blur-sm transition hover:bg-violet-950/80">Resume Project</button>}
      </div>
    </main>
  );
}
