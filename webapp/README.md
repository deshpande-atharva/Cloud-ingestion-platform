# WebApp with Healthz API, Node.js, Sequelize, and Testing

This repository contains a simple web application built with **Node.js** and **Sequelize**, providing a RESTful API with a health check endpoint (`/healthz`). The application is designed to be easy to set up and run locally, and it includes testing functionality to ensure the app behaves as expected.

## Features

- **Healthz API**: A basic health check endpoint (`/healthz`) to monitor the status of the application.
- **Sequelize ORM**: Used for managing the database and interacting with SQL databases in an easy and structured manner.
- **Automated Testing**: Unit tests and API tests are set up to verify application functionality.
  
## Prerequisites

Before setting up the application, ensure you have the following installed:

- [Node.js](https://nodejs.org/) (>= 14.0.0) for server-side functionality
- [npm](https://www.npmjs.com/) for managing dependencies and running scripts

You will also need to have access to a SQL-based database (like MySQL, PostgreSQL, etc.) and configure Sequelize to interact with it.

## Installation

Follow these steps to set up the project locally:

1. Clone the repository:

   ```bash
   git clone <your-repo-url>
