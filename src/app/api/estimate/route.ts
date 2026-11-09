const RETIRED_HEADERS = {
  "Cache-Control": "public, max-age=86400, s-maxage=86400",
  "X-Robots-Tag": "noindex",
};

function retiredResponse() {
  return new Response(null, {
    status: 204,
    headers: RETIRED_HEADERS,
  });
}

export function GET() {
  return retiredResponse();
}

export function POST() {
  return retiredResponse();
}

export function OPTIONS() {
  return retiredResponse();
}
