import { motion } from 'motion/react';

interface TypingIndicatorProps {
  label?: string;
}

export function TypingIndicator({ label = 'Analyzing locally on WebGPU' }: TypingIndicatorProps) {
  return (
    <div className="inline-flex items-center gap-2.5 text-xs text-muted-foreground" role="status" aria-live="polite">
      <div className="flex items-center gap-1" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <motion.span
            key={index}
            className="h-1.5 w-1.5 rounded-full bg-primary/70"
            animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
            transition={{
              duration: 0.9,
              repeat: Infinity,
              delay: index * 0.16,
              ease: 'easeInOut',
            }}
          />
        ))}
      </div>
      <span>{label}</span>
    </div>
  );
}
