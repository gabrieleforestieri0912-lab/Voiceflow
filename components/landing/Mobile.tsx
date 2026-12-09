"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Smartphone } from "lucide-react";
import { ButtonLink } from "@/components/ui/Primitives";
import { Reveal, Section } from "@/components/ui/Reveal";

export function Mobile() {
  const reduce = useReducedMotion();
  return (
    <Section className="pb-20 sm:pb-28">
      <div className="card-shadow grid items-center gap-8 rounded-card border border-border bg-surface p-6 sm:p-10 lg:grid-cols-2">
        <div>
          <Reveal>
            <h2 className="text-balance">Take Voiceflow anywhere</h2>
          </Reveal>
          <Reveal delay={0.05}>
            <p className="mt-3 text-muted">
              Open the web app on your phone or in any browser. Hold to talk, pick a mode, and the text is already on your clipboard.
            </p>
          </Reveal>
          <Reveal delay={0.1} className="mt-5 flex flex-col items-start gap-3">
            <ButtonLink href="/app">
              <Smartphone size={15} /> Open the web app
            </ButtonLink>
            <p className="text-sm text-dim">
              To install it: on iPhone tap Share, then Add to Home Screen. On Android and desktop Chrome use Install app.
            </p>
          </Reveal>
        </div>
        <div className="flex justify-center">
          <motion.div
            animate={reduce ? {} : { y: [0, -6, 0] }}
            transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
            className="w-[200px] rounded-[28px] border border-border bg-background p-3"
          >
            <div className="rounded-[20px] bg-surface p-4">
              <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-border" />
              <div className="grid h-10 w-10 place-items-center rounded-full bg-ocean text-white">🎙</div>
              <p className="mt-3 font-mono text-xs text-muted">“send the recap…”</p>
              <div className="mt-3 h-2 rounded-full bg-ocean" style={{ width: "80%" }} />
              <div className="mt-2 h-2 rounded-full bg-border" style={{ width: "55%" }} />
            </div>
          </motion.div>
        </div>
      </div>
    </Section>
  );
}
