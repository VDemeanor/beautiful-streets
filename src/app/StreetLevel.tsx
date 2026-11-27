'use client';

import { useEffect, useRef, useState } from 'react';
import type { LngLat } from '@/lib/types';
import { loadMaps3d } from './Photoreal';

/**
 * Eye level: Google's street photographs from where the walker is standing,
 * facing the way they are walking. As the film moves on, the picture steps
 * forward to the next photograph along the street. This is what the walk
 * will actually look like.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Props {
  apiKey: string;
  at: LngLat;
  heading: number;
}

/** A new photograph is fetched each time the walker has moved this far. */
const STEP_METRES = 22;

export default function StreetLevel({ apiKey, at, heading }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const pano = useRef<any>(null);
  const service = useRef<any>(null);
  const asked = useRef<LngLat | null>(null);
  const [missing, setMissing] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadMaps3d(apiKey)
      .then(() => (window as any).google.maps.importLibrary('streetView'))
      .then((lib: any) => {
        if (cancelled || !host.current) return;
        pano.current = new lib.StreetViewPanorama(host.current, {
          disableDefaultUI: true,
          clickToGo: false,
          showRoadLabels: false,
          linksControl: false,
          motionTracking: false,
          pov: { heading: 0, pitch: 2 },
          zoom: 0,
        });
        service.current = new lib.StreetViewService();
        setReady(true);
      })
      .catch(() => setMissing(true));
    return () => {
      cancelled = true;
      pano.current?.setVisible?.(false);
      pano.current = null;
    };
  }, [apiKey]);

  // Step to the nearest outdoor photograph whenever the walker has moved on far enough.
  useEffect(() => {
    if (!ready || !service.current) return;
    const last = asked.current;
    const moved = last ? Math.hypot((at[0] - last[0]) * 111320 * Math.cos((at[1] * Math.PI) / 180), (at[1] - last[1]) * 111320) : Infinity;
    if (moved < STEP_METRES) return;
    asked.current = at;
    service.current
      .getPanorama({ location: { lat: at[1], lng: at[0] }, radius: 40, preference: 'nearest', sources: ['outdoor'] })
      .then((found: any) => {
        const id = found?.data?.location?.pano;
        if (id && pano.current) {
          pano.current.setPano(id);
          setMissing(false);
        }
      })
      .catch(() => setMissing(true));
  }, [ready, at]);

  // Keep facing the way the walk is heading.
  useEffect(() => {
    if (ready) pano.current?.setPov({ heading, pitch: 2 });
  }, [ready, heading]);

  return (
    <div className="streetlevel">
      <div ref={host} className="streetlevel-view" />
      {missing && <p className="streetlevel-note">No street photograph here. The view picks up again further along.</p>}
    </div>
  );
}
