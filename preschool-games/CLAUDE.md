# Preschool Games — Architecture & Design

## Overview

Educational preschool playground suite designed specifically for toddlers and early learners (ages 2–5). Runs entirely client-side with zero external build step, zero remote CDN assets, and full offline capability.

## Mini-Games Included

1. **Balloon Pop & Counting (1–10)**:
   - Interactive floating balloons with speed and sinusoidal wobble.
   - Popping triggers confetti explosion, Web Audio synthesized pop, and SpeechSynthesis voice count (English / German).
   - Milestone celebration when reaching 10.

2. **Shapes & Colors Matching**:
   - 6 foundational preschool shapes (Circle, Square, Triangle, Star, Heart, Diamond) and vibrant primary/secondary colors.
   - Tap/click selection with visual target bins.
   - Spoken vocalization of shape and color upon selection and match.

3. **Animal Safari & Memory**:
   - 10 interactive animals with phonetic emoji representation.
   - Mode A: Soundboard with animated bounces and synthesized tones/speech.
   - Mode B: Toddler memory card matching (2x3 grid) with immediate auditory feedback.

4. **Rainbow Xylophone**:
   - 8 rainbow-graded bars tuned C4–C5 (Do to Do²).
   - Dual-oscillator acoustic xylophone synthesis (fundamental + woody percussion overtone).
   - Follow-the-bouncing-star mode for nursery songs (*Twinkle Twinkle*, *Alle meine Entchen*, *Old MacDonald*).

5. **Magic Finger Paint & Stamps**:
   - Touch and pointer drawing with large 14px rounded stroke and vibrant preschool palette.
   - Animal and fun stamps (🐻, 🦁, 🦄, 🐶, ⭐, 🎈) with instant placement.

## Technical Architecture

- **Audio Engine**: Pure Web Audio API oscillators and gain envelopes (zero audio file downloads, works offline).
- **Voice Guidance**: Browser `window.speechSynthesis` with bilingual support (`de-DE` and `en-US`).
- **Responsive Controls**: Toddler-safe UI, high-contrast buttons (48px+ touch targets), fullscreen toggle (`⛶`).
- **Deep Linking**: Supports `?game=balloons|shapes|animals|music|paint` and `?lang=en|de`.
