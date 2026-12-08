import { lookup } from 'node:dns/promises'
import net from 'node:net'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

const openAIProxyPrefix = '/__ai_proxy/openai'
const DEV_PROXY_BLOCKED_HEADER = 'X-Dev-Proxy-Blocked'

function getBackendTarget(mode: string): string {
    return loadEnv(mode, process.cwd(), '').VITE_BACKEND_TARGET?.trim() || 'http://127.0.0.1:3001'
}

function isLoopbackAddress(address: string | undefined): boolean {
    if (!address) return false
    const normalized = address.trim().toLowerCase()
    return normalized === '127.0.0.1' || normalized === '::1' || normalized === '::ffff:127.0.0.1'
}

function isPrivateOrReservedIpv4(ip: string): boolean {
    const parts = ip.split('.').map(Number)
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true
    const [a, b] = parts
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true // Link-local / Cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 198 && (b === 18 || b === 19)) return true // Benchmark
    if (a >= 224) return true // Multicast & Reserved
    return false
}

function isPrivateOrReservedIp(rawIp: string): boolean {
    const ip = rawIp.trim().toLowerCase()
    const ipType = net.isIP(ip)
    if (ipType === 4) return isPrivateOrReservedIpv4(ip)
    if (ipType === 6) {
        if (ip === '::' || ip === '::1') return true
        if (ip.startsWith('::ffff:')) {
            const mappedV4 = ip.slice('::ffff:'.length)
            if (net.isIP(mappedV4) === 4) return isPrivateOrReservedIpv4(mappedV4)
        }
        // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
        if (/^(fc|fd|fe[89ab]|ff)/.test(ip)) return true
        return false
    }
    return true
}

async function validateProxyTarget(baseUrl: URL, allowedHosts: Set<string>): Promise<string | null> {
    if (baseUrl.username || baseUrl.password) {
        return 'Proxy target must not include credentials'
    }
    const host = baseUrl.hostname.toLowerCase()
    const isExplicitlyAllowed = allowedHosts.has(host)
    if (isExplicitlyAllowed) {
        if (!['http:', 'https:'].includes(baseUrl.protocol)) {
            return 'Invalid baseUrl protocol'
        }
        return null
    }

    if (baseUrl.protocol !== 'https:') {
        return 'Dev proxy only allows https:// public targets (configure VITE_AI_PROXY_ALLOWED_HOSTS to allow custom hosts)'
    }
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
        return 'Dev proxy blocks localhost/local targets'
    }
    if (net.isIP(host) !== 0) {
        return isPrivateOrReservedIp(host) ? 'Dev proxy blocks private or reserved IP targets' : null
    }

    try {
        const resolved = await lookup(host, { all: true })
        if (resolved.length === 0 || resolved.some(entry => isPrivateOrReservedIp(entry.address))) {
            return 'Dev proxy blocks targets resolving to private or reserved IP addresses'
        }
        return null
    } catch {
        return 'Unable to resolve proxy target host'
    }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '')
    const devHost = env.VITE_DEV_HOST?.trim() || '127.0.0.1'
    const allowLanProxy = env.VITE_AI_PROXY_ALLOW_LAN?.trim().toLowerCase() === 'true'
    const allowedProxyHosts = new Set(
        (env.VITE_AI_PROXY_ALLOWED_HOSTS || '')
            .split(',')
            .map(h => h.trim().toLowerCase())
            .filter(Boolean)
    )

    return {
    // 生产环境部署在 /ai/ 子路径下，开发环境使用根路径 /。
    base: mode === 'production' ? '/ai/' : '/',
    server: {
        // 默认仅绑定本机回环；确需局域网真机调试时显式设置 VITE_DEV_HOST=0.0.0.0。
        host: devHost,
        proxy: {
            '/api': {
                target: getBackendTarget(mode),
                changeOrigin: true,
            },
        },
    },
    plugins: [
        {
            name: 'openai-compatible-dev-proxy',
            configureServer(server) {
                server.middlewares.use(openAIProxyPrefix, async (req, res) => {
                    try {
                        // 仅允许本机回环调用开发代理，防止局域网其他设备将开发机作为 SSRF 跳板
                        if (!allowLanProxy && !isLoopbackAddress(req.socket.remoteAddress)) {
                            res.statusCode = 403
                            res.setHeader(DEV_PROXY_BLOCKED_HEADER, 'non-loopback-client')
                            res.end('Dev proxy is restricted to loopback clients')
                            return
                        }

                        // 前端请求本地同源地址，真实厂商根地址通过 baseUrl 参数传进来。
                        const incomingUrl = new URL(req.url ?? '/', 'http://localhost')
                        const rawBaseUrl = incomingUrl.searchParams.get('baseUrl')

                        if (!rawBaseUrl) {
                            res.statusCode = 400
                            res.end('Missing baseUrl')
                            return
                        }

                        const baseUrl = new URL(rawBaseUrl)
                        const blockedReason = await validateProxyTarget(baseUrl, allowedProxyHosts)
                        if (blockedReason) {
                            res.statusCode = 403
                            res.setHeader(DEV_PROXY_BLOCKED_HEADER, 'ssrf-guard')
                            res.end(blockedReason)
                            return
                        }

                        const basePath = baseUrl.pathname.replace(/\/+$/, '')
                        const targetPath = incomingUrl.pathname.replace(/\/+$/, '')
                        const targetUrl = new URL(`${basePath}${targetPath}`, baseUrl)

                        // 除 baseUrl 以外的查询参数继续转发给厂商。
                        incomingUrl.searchParams.forEach((value, key) => {
                            if (key !== 'baseUrl') targetUrl.searchParams.append(key, value)
                        })

                        // 严格请求头过滤：仅转发模型提供商所需的必要头，严禁泄漏 Cookie、应用会话与内部请求头
                        const allowedExactHeaders = new Set([
                            'accept',
                            'accept-language',
                            'authorization',
                            'content-type',
                            'user-agent',
                            'x-api-key',
                            'anthropic-version',
                        ])
                        const allowedHeaderPrefixes = ['x-stainless-', 'anthropic-']

                        const headers = new Headers()
                        for (const [key, val] of Object.entries(req.headers)) {
                            if (!val) continue
                            const lowerKey = key.toLowerCase()
                            // 明确排除 Cookie、内部请求头以及本地连接头
                            if (['cookie', 'x-requested-with', 'host', 'connection'].includes(lowerKey)) {
                                continue
                            }
                            if (allowedExactHeaders.has(lowerKey) || allowedHeaderPrefixes.some(prefix => lowerKey.startsWith(prefix))) {
                                if (Array.isArray(val)) {
                                    for (const item of val) headers.append(key, item)
                                } else {
                                    headers.set(key, val)
                                }
                            }
                        }

                        const proxyResponse = await fetch(targetUrl, {
                            method: req.method,
                            headers,
                            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req,
                            // 禁止自动跟随 3xx 重定向，防止公网域名跳转到 127.0.0.1 或内网元数据地址
                            redirect: 'manual',
                            duplex: 'half',
                        } as RequestInit & { duplex: 'half' })

                        if (proxyResponse.status >= 300 && proxyResponse.status < 400) {
                            res.statusCode = 502
                            res.setHeader(DEV_PROXY_BLOCKED_HEADER, 'redirect-blocked')
                            res.end('Dev proxy blocked upstream redirect response')
                            return
                        }

                        res.statusCode = proxyResponse.status
                        proxyResponse.headers.forEach((value, key) => {
                            const lowerKey = key.toLowerCase()
                            // 这些头由 Node 响应流重新计算，直接透传可能导致客户端解码或长度不一致。
                            if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(lowerKey)) {
                                res.setHeader(key, value)
                            }
                        })

                        if (!proxyResponse.body) {
                            res.end()
                            return
                        }

                        for await (const chunk of proxyResponse.body as any) {
                            res.write(chunk)
                        }
                        res.end()
                    } catch (error) {
                        console.error('OpenAI-compatible dev proxy failed:', error)
                        res.statusCode = 502
                        res.end('OpenAI-compatible dev proxy failed')
                    }
                })
            },
        },
        vue(),
    ],
    build: {
        rolldownOptions: {
            input: {
                main: resolve(__dirname, 'index.html'),
                preview: resolve(__dirname, 'preview-isolated.html'),
            },
            output: {
                codeSplitting: {
                    groups: [
                        { name: 'vendor-highlight', test: /node_modules[\\/]highlight\.js/ },
                        { name: 'vendor-katex', test: /node_modules[\\/]katex/ },
                        { name: 'vendor-markdown', test: /node_modules[\\/](markdown-it|dompurify|parse5)/ },
                        { name: 'vendor-ui', test: /node_modules[\\/](vue|@bobocn|lucide-vue-next|driver\.js|dexie)/ },
                    ],
                },
            },
        },
    },
    }
})
