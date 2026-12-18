import { motion, useReducedMotion } from 'framer-motion';
import { Clapperboard, HardDrive } from 'lucide-react';

export function StudioBrand() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div className="studio-brand" initial={reduceMotion ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="studio-brand-identity">
        <span className="studio-brand-icon"><Clapperboard size={19} aria-hidden="true" /></span>
        <span><strong>Cinnamon</strong><small>ANIMATION STUDIO</small></span>
      </div>
      <span className="studio-local"><HardDrive size={14} aria-hidden="true" /> Guardado en este dispositivo</span>
    </motion.div>
  );
}
