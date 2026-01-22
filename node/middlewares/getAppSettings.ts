const getAppSettings = async (
    ctx: Context
): Promise<{
    appKey: string
    appToken: string
    initialValidationPrefixes: string[]
}> => {
    const {
        clients: { apps },
    } = ctx

    const appId = process.env.VTEX_APP_ID as string
    const settings = await apps.getAppSettings(appId)

    return settings
}

export async function getAppConfigs(
    ctx: Context,
    next: () => Promise<unknown>
) {
    ctx.state.appSettings = await getAppSettings(ctx)
    await next()
}