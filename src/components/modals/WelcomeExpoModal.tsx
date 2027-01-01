"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";

export default function WelcomeExpoModal() {
  const [isOpen, setIsOpen] = useState<boolean>(false);

  useEffect(() => {
    // Show modal once loader finishes or after short fallback delay
    const handleLoaderComplete = () => {
      setTimeout(() => {
        setIsOpen(true);
      }, 350);
    };

    const handleOpenModal = () => {
      setIsOpen(true);
    };

    window.addEventListener("hydro-loader-complete", handleLoaderComplete);
    window.addEventListener("open-welcome-modal", handleOpenModal);

    // Fallback timer in case hydro-loader-complete already fired or was skipped
    const fallbackTimer = setTimeout(() => {
      setIsOpen(true);
    }, 900);

    return () => {
      window.removeEventListener("hydro-loader-complete", handleLoaderComplete);
      window.removeEventListener("open-welcome-modal", handleOpenModal);
      clearTimeout(fallbackTimer);
    };
  }, []);

  const handleClose = () => {
    setIsOpen(false);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-3 sm:p-4">
          {/* Light translucent backdrop so hero section stays visible */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
          />

          {/* Poster popups */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 15 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="relative z-10 flex flex-col items-end gap-2 max-w-full"
          >
            <button
              onClick={handleClose}
              aria-label="Close"
              className="p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col sm:flex-row items-center sm:items-end justify-center gap-3 sm:gap-4">
              <Link
                href="/ev-rally"
                onClick={handleClose}
                className="flex flex-col shrink-0 rounded-2xl overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.6)] ring-2 ring-[#dc2638]/90"
              >
                <div className="bg-gradient-to-r from-[#dc2638] to-[#b91c1c] text-white text-center px-2.5 py-1.5 leading-tight">
                  <p className="text-[9.5px] sm:text-[10px] font-extrabold uppercase tracking-wider text-white/95">
                    Required to Participate
                  </p>
                  <p className="text-[11px] sm:text-xs font-bold">
                    Register by Jan 5, 2027
                  </p>
                </div>
                <Image
                  src="/popup-ev-rally-2027.jpg"
                  alt="Green Drive Carnival — World Heritage to Hydro Heritage EV Rally, sub event of MAW presents Himalayan Green Energy Expo. Poush 25, 2083 | Jan 9, 2027, Saturday. Free registration, mandatory by January 5, 2027 to participate. Scan or click for EV registration."
                  width={1080}
                  height={1527}
                  priority
                  sizes="(max-width: 640px) 227px, 306px"
                  className="h-[min(calc((100dvh-8.5rem)/2),20rem)] sm:h-[min(60dvh,27rem,calc((100vw-3.5rem)/1.52))] w-auto aspect-[1080/1527]"
                />
              </Link>

              <Link href="/book-stall" onClick={handleClose} className="block shrink-0">
                <Image
                  src="/popup-expo-2027.jpg"
                  alt="MAW presents Himalayan Green Energy Expo 2027, 17-19 January 2027, Bhrikutimandap, Kathmandu, with country partners and sponsors."
                  width={1080}
                  height={1528}
                  priority
                  sizes="(max-width: 640px) 227px, 306px"
                  className="h-[min(calc((100dvh-8.5rem)/2),20rem)] sm:h-[min(60dvh,27rem,calc((100vw-3.5rem)/1.52))] w-auto aspect-[1080/1528] rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.6)]"
                />
              </Link>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
