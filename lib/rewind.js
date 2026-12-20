import { api } from "@/lib/api";
import * as Clipboard from "expo-clipboard";
import { Platform } from "react-native";

/*
 * Rewind: the year-end story. The story itself is one page on the website, used by
 * the site and by this app, so both always look the same. The app loads it, hands it
 * the person's numbers (it never sees their sign-in) and does the sharing.
 */
const HOST = (process.env.EXPO_PUBLIC_REWIND_URL || "https://splitease.tech").replace(/\/+$/, "");
export const PLAYER_URL = `${HOST}/rewind/player.html`;
export const isPlayerUrl = (url) => String(url || "").split(/[?#]/)[0] === PLAYER_URL;

// Who sent a message. iPhone reports the page's full address, but Android reports only
// its origin ("https://splitease.tech"), so both count. The WebView can't leave the page.
const ORIGIN = HOST.match(/^https?:\/\/[^/]+/i)?.[0];
export const isPlayerMessage = (url) => isPlayerUrl(url) || (!!ORIGIN && String(url || "").replace(/\/$/, "") === ORIGIN);

/** The signed-in person's year, cut in their own time zone. */
export const fetchYearReview = () =>
  api
    .get("/users/me/year-review", { params: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone } })
    .then((res) => res.data);

// Instagram opens Stories directly only for apps registered with Meta. Without an
// id the picture still goes to Instagram, with "Story" as one of its choices.
const FB_APP_ID = process.env.EXPO_PUBLIC_FB_APP_ID || "";
const PACKAGE = { whatsapp: "com.whatsapp", instagram: "com.instagram.android" };

export const shareText = ({ year, title, link }) => `My ${year} on SplitEase: ${title}. Split your bills with friends: ${link}`;

const cancelled = (err) => /did not share|cancel|dismiss/i.test(String(err?.message || err));

/**
 * Sends the story picture out. `to`: "whatsapp" | "instagram" | "more".
 * WhatsApp gets the link as the caption; Instagram takes no text, so the link is
 * copied for its Link sticker (it is also printed on the picture).
 * Resolves true when an app was opened, false when the person backed out.
 */
export async function shareRewind(picture, to) {
  const { default: Share } = require("react-native-share");
  const file = { url: picture.png, type: "image/png", filename: `splitease-rewind-${picture.year}`, useInternalStorage: true };
  const direct = to === "instagram" && !!FB_APP_ID;
  // On iPhone the direct route carries the picture on the clipboard; copying would erase it.
  if (!(direct && Platform.OS === "ios")) await Clipboard.setStringAsync(picture.link).catch(() => {});

  const anyApp = async () => {
    const result = await Share.open({ ...file, message: shareText(picture), failOnCancel: false });
    return !result?.dismissedAction;
  };
  try {
    const installed = Platform.OS === "ios" || (PACKAGE[to] && (await Share.isPackageInstalled(PACKAGE[to])).isInstalled);
    if (direct && installed) {
      await Share.shareSingle({ social: Share.Social.INSTAGRAM_STORIES, appId: FB_APP_ID, backgroundImage: picture.png, linkUrl: picture.link, useInternalStorage: true });
      return true;
    }
    // iPhone's own share menu is what lists WhatsApp and Instagram there.
    if (Platform.OS === "android" && installed) {
      const social = to === "whatsapp" ? Share.Social.WHATSAPP : Share.Social.INSTAGRAM;
      await Share.shareSingle({ ...file, social, ...(to === "whatsapp" ? { message: shareText(picture) } : {}) });
      return true;
    }
  } catch (err) {
    if (cancelled(err)) return false;
    // That app refused the picture: offer every other one instead.
  }
  return anyApp();
}
