import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated } from "react-native";
import { SvgXml } from "react-native-svg";
import { SPROUT_FRAME_MS, SPROUT_WORKING_FRAMES } from "@self-sown/domain";

// Bounces, looks around and blinks while Sprout works; still when the device
// asks for reduced motion.
export default function SproutWorking({ size = 40 }: { size?: number }) {
  const [frame, setFrame] = useState(0);
  const lift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const bounce = Animated.loop(
      Animated.sequence(
        [-5, 0].map((toValue) =>
          Animated.timing(lift, {
            toValue,
            duration: 400,
            useNativeDriver: true,
          })
        )
      )
    );
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || stopped) return;
      bounce.start();
      timer = setInterval(
        () => setFrame((current) => current + 1),
        SPROUT_FRAME_MS
      );
    });
    return () => {
      stopped = true;
      bounce.stop();
      clearInterval(timer);
    };
  }, [lift]);

  return (
    <Animated.View style={{ transform: [{ translateY: lift }] }}>
      <SvgXml
        xml={SPROUT_WORKING_FRAMES[frame % SPROUT_WORKING_FRAMES.length]!}
        width={size}
        height={size}
      />
    </Animated.View>
  );
}
