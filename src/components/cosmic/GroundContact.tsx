"use client";

import { useMemo } from "react";
import { ContactShadows } from "@react-three/drei";
import { getLayout, LEVELS } from "./typography";

const COLOR = "#000000";
const MARGIN = 6; // let shadows run a little past the base so its outer foot is shaded too

/**
 * Dark contact shadows where things meet the surface under them: letters on the upper tier, the upper tier on
 * the lower, the base on the floor. These are what make each level's foot read against the next one.
 */
export default function GroundContact() {
  const { extent } = useMemo(getLayout, []);
  const w = extent.max[0] - extent.min[0] + MARGIN * 2;
  const d = extent.max[2] - extent.min[2] + MARGIN * 2;
  const x = (extent.min[0] + extent.max[0]) / 2;
  const z = (extent.min[2] + extent.max[2]) / 2;

  return (
    <>
      {/* static: only the base reaches down here */}
      <ContactShadows position={[x, LEVELS.floor + 0.02, z]} scale={[w, d]} far={LEVELS.lowerTier} resolution={1024} blur={1.6} opacity={0.55} color={COLOR} frames={1} />
      <ContactShadows
        position={[x, LEVELS.lowerTier + 0.02, z]}
        scale={[w, d]}
        far={LEVELS.upperTier - LEVELS.lowerTier}
        resolution={1024}
        blur={1.4}
        opacity={0.5}
        color={COLOR}
        frames={1}
      />
      {/* live: the character walks up here, so its feet get a contact shadow too */}
      <ContactShadows position={[x, LEVELS.upperTier + 0.02, z]} scale={[w, d]} far={2.2} resolution={2048} blur={1.2} opacity={0.6} color={COLOR} />
    </>
  );
}
