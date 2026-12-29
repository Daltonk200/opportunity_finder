import Link from "next/link";
import Notice from "@/components/Notice";

export default function NotFound() {
  return <Notice art="lost" title="This page does not exist" text="The link may be old or mistyped. Your lists are safe."><Link href="/" className="btn btn-main">Back to your opportunities</Link></Notice>;
}
