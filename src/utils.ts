/**
 * Constructs an authorization URL for an upstream service.
 *
 * @param {Object} options
 * @param {string} options.upstream_url - The base URL of the upstream service.
 * @param {string} options.client_id - The client ID of the application.
 * @param {string} options.redirect_uri - The redirect URI of the application.
 * @param {string} [options.state] - The state parameter.
 *
 * @returns {string} The authorization URL.
 */
export function getUpstreamAuthorizeUrl({
	upstream_url,
	client_id,
	scope,
	redirect_uri,
	state,
}: {
	upstream_url: string;
	client_id: string;
	scope: string;
	redirect_uri: string;
	state?: string;
}) {
	const upstream = new URL(upstream_url);
	upstream.searchParams.set("client_id", client_id);
	upstream.searchParams.set("redirect_uri", redirect_uri);
	upstream.searchParams.set("scope", scope);
	if (state) upstream.searchParams.set("state", state);
	upstream.searchParams.set("response_type", "code");
	return upstream.href;
}

/**
 * Fetches an authorization token from an upstream service.
 *
 * @param {Object} options
 * @param {string} options.client_id - The client ID of the application.
 * @param {string} options.client_secret - The client secret of the application.
 * @param {string} options.code - The authorization code.
 * @param {string} options.redirect_uri - The redirect URI of the application.
 * @param {string} options.upstream_url - The token endpoint URL of the upstream service.
 *
 * @returns {Promise<[string, null] | [null, Response]>} A promise that resolves to an array containing the access token or an error response.
 */
export async function fetchUpstreamAuthToken({
	client_id,
	client_secret,
	code,
	redirect_uri,
	upstream_url,
}: {
	code: string | undefined;
	upstream_url: string;
	client_secret: string;
	redirect_uri: string;
	client_id: string;
}): Promise<[string, string, null] | [null, Response]> {
	if (!code) {
		return [null, new Response("Missing code", { status: 400 })];
	}

	// Reddit OAuth2 requires HTTP Basic Auth with client_id as username and client_secret as password
	const authString = btoa(`${client_id}:${client_secret}`);

	const resp = await fetch(upstream_url, {
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code,
			redirect_uri
		}).toString(),
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			"Authorization": `Basic ${authString}`,
			"User-Agent": "script:tUMaKjaUoHKLjdAwNQ9V6Q:v0.0.1"
		},
		method: "POST",
	});
	if (!resp.ok) {
		console.log(await resp.text());
		return [null, new Response("Failed to fetch access token", { status: 500 })];
	}
	// Reddit returns JSON response, not form data
	const body = await resp.json();
	const accessToken = body.access_token;
	const refreshToken = body.refresh_token;
	if (!accessToken) {
		return [null, new Response("Missing access token", { status: 400 })];
	}
	return [accessToken,refreshToken, null];
}

/**
 * Refreshes an access token from an upstream service.
 *
 * @param {Object} options
 * @param {string} options.refreshToken - The refresh token of the application.
 * @param {string} options.upstream_url - The token endpoint URL of the upstream service.
 * @param {string} options.client_id - The client ID of the application.
 * @param {string} options.client_secret - The client secret of the application.
 *
 * @returns {Promise<[string, null] | [null, Response]>} A promise that resolves to an array containing the access token or an error response.
 */
export async function refreshUpstreamAuthToken({
	refreshToken,
	upstream_url,
	client_id,
	client_secret,
}: {
	refreshToken: string;
	upstream_url: string;
	client_secret: string;
	client_id: string;
}): Promise<[string, string, number, null] | [null, Response]> {
	const authString = btoa(`${client_id}:${client_secret}`);
	const resp = await fetch(upstream_url, {
		method: "POST",
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			"Authorization": `Basic ${authString}`,
			"User-Agent": "script:tUMaKjaUoHKLjdAwNQ9V6Q:v0.0.1",
		},
		body: new URLSearchParams({
			grant_type: "refresh_token",
			refresh_token: refreshToken,
		}).toString(),
	});

	if (!resp.ok) {
		try {
			console.log(await resp.text());
		} catch (error) {
			console.log("Failed to read refresh error response", error);
		}
		return [null, new Response("Failed to refresh access token", { status: 500 })];
	}

	const contentType = resp.headers.get("content-type")?.toLowerCase() ?? "";
	let accessToken: string | null = null;
	let newRefreshToken = refreshToken;
	let expiresIn = 0;

	if (contentType.includes("application/json")) {
		const data = await resp.json();
		accessToken = data?.access_token ?? null;
		if (data?.refresh_token) {
			newRefreshToken = data.refresh_token;
		}
		const rawExpires = data?.expires_in ?? data?.expires;
		const parsed =
			typeof rawExpires === "number"
				? rawExpires
				: rawExpires !== undefined
					? parseInt(String(rawExpires), 10)
					: NaN;
		if (!Number.isNaN(parsed)) {
			expiresIn = parsed;
		}
	} else {
		const body = await resp.formData();
		const tokenFromForm = body.get("access_token");
		accessToken = typeof tokenFromForm === "string" ? tokenFromForm : null;
		const refreshFromForm = body.get("refresh_token");
		if (typeof refreshFromForm === "string" && refreshFromForm.length > 0) {
			newRefreshToken = refreshFromForm;
		}
		const expiresFromForm = body.get("expires_in");
		if (typeof expiresFromForm === "string") {
			const parsed = parseInt(expiresFromForm, 10);
			if (!Number.isNaN(parsed)) {
				expiresIn = parsed;
			}
		}
	}

	if (!accessToken) {
		return [null, new Response("Missing access token", { status: 400 })];
	}

	return [accessToken, newRefreshToken, expiresIn, null];
}
// Context from the auth process, encrypted & stored in the auth token
// and provided to the DurableMCP as this.props
export type Props = {
	login: string;
	name: string;
	email: string;
	accessToken: string;
};
