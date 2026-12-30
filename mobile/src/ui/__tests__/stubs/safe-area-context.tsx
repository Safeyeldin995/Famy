import { createElement, type ReactNode } from "react";

export const SafeAreaView = ({ children }: { children?: ReactNode }) =>
  createElement("div", null, children);
