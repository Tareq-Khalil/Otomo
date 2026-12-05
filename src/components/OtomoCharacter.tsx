import { useState } from 'react'
import { motion, AnimatePresence, useReducedMotion, type TargetAndTransition } from 'motion/react'
import type { CharacterExpression } from '@/lib/types'
import { BookOpen, Sparkles, Mic, HelpCircle, Brain } from 'lucide-react'

export type MascotMood = CharacterExpression | 'welcome'

interface OtomoCharacterProps {
  className?: string
  imageSrc?: string
  mood?: MascotMood
  size?: 'sm' | 'md' | 'lg' | 'xl'
  interactive?: boolean
  showBadge?: boolean
  subtleAnimation?: boolean
  onClick?: () => void
}

/**
 * Otomo-chan character component.
 * Uses mood-specific illustrations with expressive motion and a branded fallback.
 */
export function OtomoCharacter({
  className = '',
  imageSrc,
  mood = 'idle',
  size = 'md',
  interactive = false,
  showBadge = true,
  subtleAnimation = true,
  onClick
}: OtomoCharacterProps) {
  const [imgError, setImgError] = useState(false)
  const reduceMotion = useReducedMotion()

  const sizeConfig = {
    sm: { container: 'w-20 h-24', badge: 'text-[9px] px-2 py-0.5', iconSize: 10 },
    md: { container: 'w-32 h-36', badge: 'text-[10px] px-2.5 py-0.5', iconSize: 11 },
    lg: { container: 'w-44 h-48', badge: 'text-xs px-3 py-1', iconSize: 13 },
    xl: { container: 'w-56 h-60', badge: 'text-xs px-3 py-1', iconSize: 14 }
  }[size]

  const moodImages: Record<string, string> = {
    welcome: '/icons/otomo/welcome.png',
    idle: '/icons/otomo/welcome.png',
    reading: '/icons/otomo/studying.png',
    happy: '/icons/otomo/happy.png',
    creating: '/icons/otomo/studying.png',
    cheering: '/icons/otomo/cheering.png',
    studying: '/icons/otomo/studying.png',
    thinking: '/icons/otomo/studying.png',
    confused: '/icons/otomo/studying.png',
    moody: '/icons/otomo/studying.png',
    resting: '/icons/otomo/resting.png',
    listening: '/icons/otomo/welcome.png',
    explaining: '/icons/otomo/welcome.png'
  }

  const activeImageSrc = imageSrc ?? moodImages[mood] ?? moodImages.idle

  // Context-specific badge labels
  const badgeMeta: Record<string, { label: string; jp: string; Icon: React.ComponentType<{ size?: number; className?: string }> }> = {
    studying: { label: 'Studying', jp: '勉強中', Icon: BookOpen },
    resting: { label: 'Resting', jp: '休憩中', Icon: Sparkles },
    reading: { label: 'Reading…', jp: '読書中', Icon: BookOpen },
    thinking: { label: 'Thinking…', jp: '思考中', Icon: Brain },
    creating: { label: 'Working…', jp: '作業中', Icon: Sparkles },
    listening: { label: 'Listening…', jp: '聞いています', Icon: Mic },
    happy: { label: 'Delighted', jp: '嬉しい', Icon: Sparkles },
    confused: { label: 'Puzzled', jp: '疑問', Icon: HelpCircle },
    explaining: { label: 'Explaining', jp: '解説中', Icon: Sparkles },
    cheering: { label: 'Ganbatte!', jp: '頑張って！', Icon: Sparkles },
    moody: { label: 'Unimpressed', jp: '少し不機嫌', Icon: Brain },
    welcome: { label: 'Welcome', jp: 'お供', Icon: Sparkles },
    idle: { label: 'Companion', jp: 'お供ちゃん', Icon: Sparkles }
  }

  const currentBadge = badgeMeta[mood] || badgeMeta.idle
  const BadgeIcon = currentBadge.Icon

  // Animation variants depending on mood
  const getMotionAnimation = (): TargetAndTransition => {
    if (!subtleAnimation) return {}
    if (reduceMotion) return { transform: 'none', transition: { duration: 0.18, ease: 'easeOut' } }
    switch (mood) {
      case 'reading':
        return {
          transform: ['translateY(0px) rotate(0deg)', 'translateY(-1px) rotate(-0.5deg)', 'translateY(0px) rotate(0deg)'],
          transition: { duration: 2.4, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      case 'studying':
        return {
          transform: ['translateY(0px) rotate(0deg)', 'translateY(-1px) rotate(-0.5deg)', 'translateY(0px) rotate(0deg)'],
          transition: { duration: 4.5, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      case 'thinking':
      case 'moody':
        return {
          transform: ['translateY(0px) rotate(0deg)', 'translateY(-2px) rotate(1deg)', 'translateY(0px) rotate(0deg)'],
          transition: { duration: 3, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      case 'listening':
        return {
          transform: ['rotate(-0.5deg)', 'rotate(0.75deg)', 'rotate(-0.5deg)'],
          transition: { duration: 2.5, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      case 'creating':
        return {
          transform: ['translateY(0px) scale(1)', 'translateY(-2px) scale(1.01)', 'translateY(0px) scale(1)'],
          transition: { duration: 1.8, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      case 'explaining':
        return {
          transform: ['translateY(0px) rotate(0deg)', 'translateY(-1px) rotate(-0.5deg)', 'translateY(0px) rotate(0deg)'],
          transition: { duration: 2.2, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      case 'happy':
        return {
          transform: ['translateY(0px) scale(1)', 'translateY(-3px) scale(1.015)', 'translateY(0px) scale(1)'],
          transition: { duration: 0.45, ease: [0.23, 1, 0.32, 1] }
        }
      case 'confused':
        return {
          transform: ['rotate(0deg)', 'rotate(1.5deg)', 'rotate(0deg)'],
          transition: { duration: 2.2, repeat: Infinity, ease: [0.77, 0, 0.175, 1] }
        }
      default:
        return { transform: 'none' }
    }
  }

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex flex-col items-center select-none ${interactive ? 'cursor-pointer' : ''} ${className}`}
      role="img"
      aria-label={`Otomo-chan: ${currentBadge.label}`}
    >
      <motion.div
        animate={getMotionAnimation()}
        className="relative flex flex-col items-center"
      >
        {!imgError && activeImageSrc ? (
          <div className="relative">
            <motion.img
              key={activeImageSrc}
              initial={{ opacity: 0, transform: 'translateY(4px) scale(0.96)' }}
              animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              className={`${sizeConfig.container} object-contain drop-shadow-[0_8px_16px_rgba(217,15,32,0.12)]`}
              src={activeImageSrc}
              alt=""
              draggable={false}
              onError={() => setImgError(true)}
            />

            {/* Subtle state indicator overlay */}
            <AnimatePresence>
              {(mood === 'studying' || mood === 'reading') && (
                <motion.div
                  initial={{ opacity: 0, transform: 'scale(0.92)' }}
                  animate={{ opacity: 1, transform: 'scale(1)' }}
                  exit={{ opacity: 0 }}
                  className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-white shadow-sm border border-surface"
                  title="Studying with you"
                >
                  <BookOpen size={12} />
                </motion.div>
              )}
              {(mood === 'listening' || mood === 'creating') && (
                <motion.div
                  initial={{ opacity: 0, transform: 'scale(0.92)' }}
                  animate={{ opacity: 1, transform: 'scale(1)' }}
                  exit={{ opacity: 0 }}
                  className="absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-sakura text-white shadow-sm border border-surface"
                >
                  {mood === 'listening' ? <Mic size={12} /> : <Sparkles size={12} />}
                </motion.div>
              )}
              {(mood === 'thinking' || mood === 'explaining') && (
                <motion.div
                  initial={{ opacity: 0, transform: 'scale(0.92)' }}
                  animate={{ opacity: 1, transform: 'scale(1)' }}
                  exit={{ opacity: 0 }}
                  className="absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-ink text-surface shadow-sm border border-line"
                >
                  {mood === 'thinking' ? <Brain size={12} /> : <Sparkles size={12} />}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ) : (
          /* High-quality Vector Anime Fallback if image fails or before load */
          <div className={`${sizeConfig.container} relative flex flex-col items-center justify-center rounded-2xl border border-accent/20 bg-surface/90 p-2 shadow-inner backdrop-blur-sm`}>
            <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-accent/10 border border-accent/30 text-accent">
              <span className="font-display text-xl font-bold italic">供</span>
              <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] text-white">
                ★
              </span>
            </div>
            <span className="mt-1 font-mono text-[10px] tracking-widest text-ink/80 uppercase">
              Otomo-chan
            </span>
          </div>
        )}

        {/* Status Badge */}
        {showBadge && (
          <span
            className={`mt-2 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/95 ${sizeConfig.badge} font-mono tracking-wider text-ink shadow-sm backdrop-blur-md transition-colors`}
          >
            <BadgeIcon size={sizeConfig.iconSize} className="text-accent shrink-0" />
            <span className="font-medium">{currentBadge.label}</span>
            <span className="jp text-[9px] opacity-70">· {currentBadge.jp}</span>
          </span>
        )}
      </motion.div>
    </div>
  )
}
