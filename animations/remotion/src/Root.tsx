import React from "react";
import { Composition } from "remotion";
import { Intro } from "./Intro";

export const Root: React.FC = () => (
  <Composition id="Intro" component={Intro} durationInFrames={105} fps={30} width={1280} height={720} />
);
