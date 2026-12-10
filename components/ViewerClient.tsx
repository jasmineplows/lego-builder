"use client";

import dynamic from "next/dynamic";

// The 3D viewer only runs in the browser.
const BrickViewer = dynamic(() => import("./BrickViewer"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-3xl bg-white/60" />,
});

export default BrickViewer;
