import { motion, useReducedMotion } from 'framer-motion'
import { slideUp } from './variants.js'

function Reveal({ children, className, variants = slideUp }) {
  const shouldReduceMotion = useReducedMotion()

  return (
    <motion.div
      className={className}
      initial={shouldReduceMotion ? false : 'hidden'}
      whileInView={shouldReduceMotion ? undefined : 'visible'}
      viewport={{ once: true, amount: 0.2 }}
      variants={variants}
    >
      {children}
    </motion.div>
  )
}

export default Reveal
