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
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
          {/* Light translucent backdrop so hero section stays visible */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
          />

          {/* Poster popup */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 15 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="relative z-10 w-full max-w-[min(32rem,calc((100dvh-2rem)*0.8))]"
          >
            <button
              onClick={handleClose}
              aria-label="Close"
              className="absolute top-2 right-2 z-10 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <Link href="/book-stall" onClick={handleClose} className="block">
              <Image
                src="/popup.jpg"
                alt="3 reasons to participate at Himalayan Green Energy Expo 2027, 17-19 January 2027, Bhrikutimandap, Kathmandu. Book your space now."
                width={1080}
                height={1350}
                priority
                sizes="(max-width: 640px) 100vw, 32rem"
                className="w-full h-auto rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.6)]"
              />
            </Link>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
