import React from "react";
import { Composition } from "remotion";
import { ALTO, ANCHO, FPS, PLAN } from "./plan";
import { Video } from "./Video";

export const Root: React.FC = () => <Composition id="Cubico" component={Video} durationInFrames={PLAN.duracion} fps={FPS} width={ANCHO} height={ALTO} defaultProps={{ limpio: false }} />;
