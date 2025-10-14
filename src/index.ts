import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { Octokit } from "octokit";
import { z } from "zod";
import { RedditHandler } from "./reddit-handler";
import { env } from 'cloudflare:workers';

// Context from the auth process, encrypted & stored in the auth token
// and provided to the DurableMCP as this.props
type Props = {
	login: string;
	name: string;
	email: string;
	accessToken: string;
};

const ALLOWED_USERNAMES = new Set<string>([
	// Add Reddit usernames of users who should have access to the image generation tool
	// For example: 'yourusername', 'coworkerusername'
]);
import { RedditClient } from 'reddit-node-sdk';
import { refreshUpstreamAuthToken } from "./utils";

const client = new RedditClient('script:tUMaKjaUoHKLjdAwNQ9V6Q:v0.0.1');
export class MyMCP extends McpAgent<Env, Record<string, never>, Props> {
	server = new McpServer({
		name: "Reddit OAuth Proxy Demo",
		version: "1.0.0",
	});

	async init() {
		// Hello, world!
		this.server.tool(
			"add",
			"Add two numbers the way only MCP can",
			{ a: z.number(), b: z.number() },
			async ({ a, b }) => ({
				content: [{ text: String(a + b), type: "text" }],
			}),
		);
		// Hello, world!
		this.server.tool(
			"search",
			"Search links page.",
			{ q: z.string(), limit: z.number().default(10), subreddit: z.string().optional() },
			async (params) => {
				try {
					const results = await client.search(this.props?.accessToken || '', params);
					return {
						content: [
							{
								text: JSON.stringify(results.data),
								type: "text",
							},
						],
					};
				} catch (error) {
					console.log(error)
					return {
						isError: true,
						content: [
							{
								text: JSON.stringify(error),
								type: "text",
							},
						],
					};
				}

			},
		);
		// Use the upstream access token to facilitate tools
		this.server.tool(
			"userInfo",
			"Get user info from Reddit",
			{},
			async () => {
				// Fetch the user info from Reddit using direct API call
				const userResponse = await client.getMe(this.props?.accessToken || '')

				return {
					content: [
						{
							text: JSON.stringify(userResponse),
							type: "text",
						},
					],
				};
			},
		);

		this.server.tool(
			"reddit_fetch_post_comments",
			"检索指定 Reddit 子版块中的帖子内容（包括标题、正文、元数据）和其所有评论（包括嵌套回复）。工具会自动处理分页和“更多”评论的展开，确保返回完整树状结构。返回 JSON 格式的数据，支持 OAuth 认证以避免速率限制。适用于分析热门帖子或构建评论数据集。",
			{ subreddit: z.string(), article: z.string() },
			async (params) => {
				try {
					const results = await client.getComments(this.props?.accessToken || '', params);
					return {
						content: [
							{
								text: JSON.stringify(results),
								type: "text",
							},
						],
					};
				} catch (error) {
					console.log(error)
					return {
						isError: true,
						content: [
							{
								text: JSON.stringify(error),
								type: "text",
							},
						],
					};
				}

			},
		)
		// reddit_fetch_hot
		this.server.tool(
			"reddit_fetch_hot",
			"检索指定 Reddit 子版块的热门帖子 RSS 列表，支持按地理位置（g 参数）过滤热门内容、分页导航（after/before）和结果限制。返回结构化 JSON 数据，包括帖子元数据、标题、链接等，适用于 RSS 订阅或热门内容聚合。支持扩展子版块细节（sr_detail）以获取更多 subreddit 信息。",
			{ subreddit: z.string() },
			async (params) => {
				try {
					const results = await client.getHot(this.props?.accessToken || '', params);
					return {
						content: [
							{
								text: JSON.stringify(results),
								type: "text",
							},
						],
					};
				} catch (error) {
					console.log(error)
					return {
						isError: true,
						content: [
							{
								text: JSON.stringify(error),
								type: "text",
							},
						],
					};
				}

			},
		)

	}
}

export default new OAuthProvider({
	apiHandlers: {
		'/mcp': MyMCP.serve('/mcp'),
		'/sse': MyMCP.serveSSE('/sse'),
	},
	defaultHandler: RedditHandler as any,
	authorizeEndpoint: '/authorize',
	tokenEndpoint: '/token',
	clientRegistrationEndpoint: '/register',
	tokenExchangeCallback: async (options) => {
		if (options.grantType === 'authorization_code') {
			return {
				accessTokenProps: options.props,
				accessTokenTTL: options.props.expiresIn,
			};
		}
		if (options.grantType === 'refresh_token') {
			const [accessToken, refreshToken, expiresIn, errResponse] = await refreshUpstreamAuthToken({
				refreshToken: options.props.refreshToken,
				upstream_url: 'https://www.reddit.com/api/v1/access_token',
				client_id: env.REDDIT_CLIENT_ID,
				client_secret: env.REDDIT_CLIENT_SECRET,
			});
			// console.log('refreshUpstreamAuthToken', refreshToken)
			if (!errResponse) {
				return {
					newProps: {
						...options.props,
						accessToken: accessToken,
						refreshToken: refreshToken,
					},
					accessTokenTTL: expiresIn,
				};
			}
		}
	},
});