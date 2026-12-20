'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Calendar, Clock, MapPin, ArrowRight, Car, Bike, Zap, AlertCircle } from 'lucide-react';
import { ScrollReveal } from '@/components/ui';

const CLOUDINARY_VIDEO = 'https://res.cloudinary.com/gztboref/video/upload';
// `so_<seconds>` picks the frame Cloudinary uses as the still shown before playing
const VIDEOS = [
  {
    title: 'A glimpse of the carnival',
    src: `${CLOUDINARY_VIDEO}/v1796619545/expo/videos/green-drive-glimpse.mp4`,
    poster: `${CLOUDINARY_VIDEO}/so_41/v1796619545/expo/videos/green-drive-glimpse.jpg`,
  },
  {
    title: 'The rally route',
    src: `${CLOUDINARY_VIDEO}/v1796619580/expo/videos/green-drive-route.mp4`,
    poster: `${CLOUDINARY_VIDEO}/so_35/v1796619580/expo/videos/green-drive-route.jpg`,
  },
];

export function GreenDriveCarnivalSection() {
  return (
    <section
      id="green-drive-carnival"
      className="relative w-full py-16 sm:py-24 bg-white text-slate-900 font-inter-tight border-b border-slate-100"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-12">
        <ScrollReveal direction="up" distance={30} duration={0.8}>
          <div className="relative rounded-[28px] bg-[#04281E] border border-emerald-900 p-6 sm:p-10 lg:p-12 shadow-2xl overflow-hidden text-white">
            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              {/* Poster */}
              <Link
                href="/ev-rally"
                className="lg:col-span-5 order-2 lg:order-1 block w-full max-w-sm mx-auto rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/10 hover:ring-emerald-300/50 transition"
              >
                <Image
                  src="/images/attractions/green-drive-carnival.webp"
                  alt="Green Drive Carnival poster: World Heritage to Hydro Heritage, Saturday 9 January 2027"
                  width={1200}
                  height={1698}
                  sizes="(min-width: 1024px) 384px, 90vw"
                  className="w-full h-auto"
                />
              </Link>

              {/* Details */}
              <div className="lg:col-span-7 order-1 lg:order-2 flex flex-col justify-center space-y-6">
                <div>
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-xs font-bold text-[#00E599] uppercase tracking-wider font-mono">
                      EV Rally · Expo Sub-event
                    </span>
                    <div className="w-12 h-0.5 bg-[#00E599]/40 rounded-full" />
                  </div>

                  <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-bold text-white tracking-tight leading-[1.15]">
                    Green Drive Carnival <br />
                    <span className="text-[#00E599]">World Heritage to Hydro Heritage</span>
                  </h2>

                  <p className="mt-4 text-sm sm:text-base text-emerald-50/80 max-w-xl">
                    Electric cars and two-wheelers drive together from Bhrikutimandap to the Pharping Chandrajyoti
                    Hydropower Station, Nepal&apos;s first hydropower plant (1911 AD), followed by an afternoon carnival.
                  </p>
                </div>

                <div className="py-4 border-y border-emerald-800/60 space-y-3">
                  <div className="flex items-center gap-2 text-sm text-slate-100">
                    <Calendar className="w-4 h-4 text-[#00E599] shrink-0" />
                    <span className="font-semibold">Saturday, 9 January 2027 · Poush 25, 2083</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-slate-100">
                    <MapPin className="w-4 h-4 text-[#00E599] shrink-0" />
                    <span className="font-semibold">Bhrikutimandap → Pharping Hydropower Station</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-slate-100">
                    <Clock className="w-4 h-4 text-[#00E599] shrink-0" />
                    <span className="font-semibold">Reporting 8:00 AM · Flag-off 9:00 AM · Carnival 12:15–4:00 PM</span>
                  </div>
                  <div className="flex items-start gap-2.5 rounded-xl bg-[#dc2638]/20 border border-[#ff6b7a]/50 px-3.5 py-2.5 text-sm text-white">
                    <AlertCircle className="w-4 h-4 text-[#ff8a95] shrink-0 mt-0.5" />
                    <span>
                      <strong className="font-bold text-[#ffb4bc]">Registration mandatory to participate:</strong>{' '}
                      Pre-register by <strong className="font-bold underline underline-offset-2">Tuesday, 5 January 2027 (Poush 21, 2083)</strong>.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-emerald-100/80 pt-1">
                    <span className="flex items-center gap-1.5"><Car className="w-3.5 h-3.5" /> Electric cars &amp; SUVs</span>
                    <span className="flex items-center gap-1.5"><Bike className="w-3.5 h-3.5" /> EV two-wheelers</span>
                    <span className="flex items-center gap-1.5"><Zap className="w-3.5 h-3.5" /> Selfie, decoration &amp; video contests</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <Link
                    href="/ev-rally"
                    className="py-3.5 px-6 rounded-xl bg-[#00E599] hover:bg-[#00cc88] active:scale-[0.99] text-[#04281E] font-bold text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/10 transition-all duration-200"
                  >
                    <span>Register Your EV</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <span className="text-xs text-emerald-100/80">Free participation · Register by 5 Jan 2027</span>
                </div>
              </div>
            </div>

            {/* Videos */}
            <div className="relative z-10 mt-10 pt-8 border-t border-emerald-800/60 grid grid-cols-1 sm:grid-cols-2 gap-8 max-w-2xl mx-auto">
              {VIDEOS.map((v) => (
                <figure key={v.src} className="w-full max-w-[300px] mx-auto">
                  <div className="aspect-[9/16] rounded-2xl overflow-hidden bg-black ring-1 ring-white/10">
                    <video
                      src={v.src}
                      poster={v.poster}
                      controls
                      playsInline
                      preload="none"
                      aria-label={v.title}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <figcaption className="mt-3 text-center text-sm font-semibold text-white">{v.title}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
