@Test(SiteTestSetup, {"partition":"tests"})
export default class DrawerServiceTest {
  /**
   * @param {boolean} open
   * @param {string} reason
   * @returns {CustomEvent<{ open: boolean, reason: string }>}
   */
  drawerEvent(open, reason) {
    const event = new CustomEvent('toggle', { detail: { open, reason } })
    Object.defineProperty(event, 'target', { value: { id: 'docs-nav-panel' } })
    return event
  }

  /** @returns {DrawerService} */
  service() {
    const drawer = new DrawerService()
    drawer.taskScheduler = { render: async () => {} }
    return drawer
  }

  testStartsClosed() {
    const drawer = this.service()
    Assert.equals(false, drawer.open, 'the drawer starts closed')
  }

  testToggleOpensAndCloses() {
    const drawer = this.service()
    drawer.toggle()
    Assert.isTrue(drawer.open, 'the first toggle opens the drawer')
    drawer.toggle()
    Assert.equals(false, drawer.open, 'the second toggle closes the drawer')
  }

  testOpenNarrowDrawerCoversThePage() {
    const drawer = this.service()
    drawer.wide = false
    drawer.toggle()
    Assert.isTrue(drawer.covering(), 'an open drawer on a narrow screen covers the page')
  }

  testWideDrawerNeverCoversThePage() {
    const drawer = this.service()
    drawer.wide = true
    drawer.open = true
    Assert.equals(false, drawer.covering(), 'a drawer beside the page does not cover it')
  }

  testDrawerEventSetsTheState() {
    const drawer = this.service()
    drawer.open = true
    drawer.changed(this.drawerEvent(false, 'escape'))
    Assert.equals(false, drawer.open, 'Escape in the drawer closes it')
  }

  testEventsFromInnerGroupsAreIgnored() {
    const drawer = this.service()
    drawer.open = true
    const event = this.drawerEvent(false, 'toggle')
    Object.defineProperty(event, 'target', { value: { id: 'w-list-group-guides' } })
    drawer.changed(event)
    Assert.isTrue(drawer.open, 'a folding section does not close the drawer')
  }
}
