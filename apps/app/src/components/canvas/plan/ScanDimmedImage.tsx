import { forwardRef, type ComponentProps } from 'react'
import type Konva from 'konva'
import { Image } from 'react-konva'
import { useWallScanBackdropOpacity } from '@/hooks/plan/useWallScanBackdropOpacity'

/** The plan background image; dimmed to 50% while a wall scan awaits the user's decision. */
export const ScanDimmedImage = forwardRef<Konva.Image, ComponentProps<typeof Image>>(
  function ScanDimmedImage({ opacity, ...props }, ref) {
    const scanOpacity = useWallScanBackdropOpacity()
    return <Image ref={ref} {...(props as ComponentProps<typeof Image>)} opacity={scanOpacity === null ? opacity : scanOpacity / 100} />
  }
)
