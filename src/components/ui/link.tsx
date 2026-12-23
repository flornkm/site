import { Link as RouterLink } from "@tanstack/react-router";
import React from "react";

// A link in running text: a faint underline that darkens on hover and goes while pressed.
export const INLINE_LINK =
  "underline decoration-tertiary/30 decoration-1 underline-offset-[3px] transition-all duration-200 hover:decoration-tertiary/70 active:no-underline";

type AnchorProps = React.ComponentPropsWithRef<"a">;

export const Link = React.forwardRef<HTMLAnchorElement, AnchorProps>(function Link(props, ref) {
  const { href, target, ...rest } = props;

  const isExternal =
    !href ||
    target === "_blank" ||
    href.startsWith("http") ||
    href.startsWith("mailto:") ||
    href.startsWith("tel:") ||
    href.startsWith("#");

  if (isExternal) {
    return <a ref={ref} href={href} target={target} {...rest} />;
  }

  return <RouterLink ref={ref} to={href} {...rest} />;
});

Link.displayName = "Link";
