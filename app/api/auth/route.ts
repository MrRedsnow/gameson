import { beginSocialLogin } from "../../../lib/social-auth";

export const runtime = "edge";

export async function GET(request: Request) {
  return beginSocialLogin(request);
}
