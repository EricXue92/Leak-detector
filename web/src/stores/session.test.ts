import type { CurrentUser } from '@/api/types'
import { useSession } from './session'

const project = (id: string, organizationId: string) => ({ id, organizationId, name: id }) as CurrentUser['projects'][number]
const user = (...projects: CurrentUser['projects']) => ({ id: 'usr_1', name: 'Test', permissions: ['*'], projects }) as CurrentUser
const tokens = { accessToken: 'a', refreshToken: 'r' }
const scope = () => ({ organizationId: useSession.getState().organizationId, projectId: useSession.getState().projectId })

beforeEach(() => {
  useSession.setState({ accessToken: null, refreshToken: null, user: null, organizationId: null, projectId: null })
})

describe('project scope follows the projects the user can open', () => {
  it('starts in the first project on first sign-in', () => {
    useSession.getState().signIn({ ...tokens, user: user(project('prj_a', 'org_1'), project('prj_b', 'org_2')) })
    expect(scope()).toEqual({ organizationId: 'org_1', projectId: 'prj_a' })
  })

  it('keeps a remembered project that still exists', () => {
    useSession.setState({ organizationId: 'org_2', projectId: 'prj_b' })
    useSession.getState().signIn({ ...tokens, user: user(project('prj_a', 'org_1'), project('prj_b', 'org_2')) })
    expect(scope()).toEqual({ organizationId: 'org_2', projectId: 'prj_b' })
  })

  it('replaces a remembered project the user can no longer open when signing in', () => {
    useSession.setState({ organizationId: 'org_9', projectId: 'prj_gone' })
    useSession.getState().signIn({ ...tokens, user: user(project('prj_a', 'org_1'), project('prj_b', 'org_2')) })
    expect(scope()).toEqual({ organizationId: 'org_1', projectId: 'prj_a' })
  })

  it('replaces it when the user is refreshed in a session that is already signed in', () => {
    useSession.setState({ ...tokens, organizationId: 'org_9', projectId: 'prj_gone' })
    useSession.getState().setUser(user(project('prj_a', 'org_1')))
    expect(scope()).toEqual({ organizationId: 'org_1', projectId: 'prj_a' })
  })

  it('stores the refreshed user, including projects added since sign-in', () => {
    useSession.getState().signIn({ ...tokens, user: user(project('prj_a', 'org_1')) })
    useSession.getState().setUser(user(project('prj_a', 'org_1'), project('prj_new', 'org_1')))
    expect(useSession.getState().user?.projects.map((p) => p.id)).toEqual(['prj_a', 'prj_new'])
    expect(scope()).toEqual({ organizationId: 'org_1', projectId: 'prj_a' })
  })

  it('keeps "all projects" when the user is refreshed', () => {
    useSession.setState({ ...tokens, organizationId: null, projectId: null })
    useSession.getState().setUser(user(project('prj_a', 'org_1')))
    expect(scope()).toEqual({ organizationId: null, projectId: null })
  })
})
