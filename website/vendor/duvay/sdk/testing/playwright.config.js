import { ProjectFile } from '../tool/project-file.js';
import { PlaywrightSettings } from './playwright-settings.js';

export default PlaywrightSettings.forProject(ProjectFile.locate());
